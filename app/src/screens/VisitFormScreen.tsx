import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Camera, CheckCircle2, ChevronLeft, Clock, Edit3, Trash2 } from "lucide-react-native";
import {
  CareTemplateField,
  ClinicalThreshold,
  editNurseVisitReport,
  ExtraTestItem,
  fetchClinicalThresholds,
  fetchNursePatients,
  fetchNurseReports,
  fetchVisitForm,
  fetchVisitReport,
  NurseVisit,
  setVisitHandoverNote,
  submitVisitReport,
  VisitExtraItemRecord,
} from "../api";
import { ErrorState, LoadingState } from "../components/States";
import { AddExtraItemModal } from "../components/nurse/AddExtraItemModal";
import { AddExtraTestModal } from "../components/nurse/AddExtraTestModal";
import { getInitials, NurseSyncPill } from "../components/nurse/NurseSyncPill";
import { WoundPhotoComparisonCard } from "../components/nurse/WoundPhotoComparisonCard";
import {
  FormValuesMap,
  TemplateFormRenderer,
  validateFieldsGroup,
} from "../components/nurse/TemplateFormRenderer";
import { AppLang, getNurseStr } from "../i18n";
import {
  clearVisitDraft,
  enqueuePendingReport,
  loadVisitDraft,
  saveVisitDraft,
  useNurseConnectivity,
} from "../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../theme";
import { formatFriendlyDateTime } from "../utils/dateFormat";

interface PhotoItem {
  uri: string;
  file_name: string;
  content_type: string;
  data_base64: string;
}

export default function VisitFormScreen({
  token,
  visit,
  lang = "en",
  initialSuppliesChecked = [],
  editMode = false,
  onSubmitted,
  onBack,
}: {
  token: string;
  visit: NurseVisit;
  lang?: AppLang;
  initialSuppliesChecked?: string[];
  editMode?: boolean;
  onSubmitted: () => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState<2 | 3 | 4 | 5 | 6 | 7>(2); // 2..6 = stepper, 7 = done
  const [fields, setFields] = useState<CareTemplateField[]>([]);
  const [templateNames, setTemplateNames] = useState<string[]>([]);
  const [thresholds, setThresholds] = useState<ClinicalThreshold[]>([]);
  const [lastVitalsText, setLastVitalsText] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [values, setValues] = useState<FormValuesMap>({});
  const [tempUnit, setTempUnit] = useState<"F" | "C">("F");
  const [notes, setNotes] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [handoverNote, setHandoverNote] = useState(visit.handover_note || "");
  const [extraTests, setExtraTests] = useState<ExtraTestItem[]>([]);
  const [extraItems, setExtraItems] = useState<VisitExtraItemRecord[]>([]);
  const [showExtraTestModal, setShowExtraTestModal] = useState(false);
  const [showExtraItemModal, setShowExtraItemModal] = useState(false);
  const [editReason, setEditReason] = useState("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [suppliesChecked, setSuppliesChecked] = useState<string[]>(initialSuppliesChecked);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draftMsg, setDraftMsg] = useState("");
  const [queuedOffline, setQueuedOffline] = useState(false);
  const [resultVersion, setResultVersion] = useState<number>(1);
  const [canEditAfter, setCanEditAfter] = useState(true);
  const [editDeadline, setEditDeadline] = useState<string | null>(null);
  const [isEditingNow, setIsEditingNow] = useState(editMode);

  const { isOnline, refreshPending } = useNurseConnectivity(token);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [cfg, thr, patients] = await Promise.all([
        fetchVisitForm(token, visit.patient_id),
        fetchClinicalThresholds(token).catch(() => [] as ClinicalThreshold[]),
        fetchNursePatients(token).catch(() => []),
      ]);
      setFields(cfg.fields || []);
      setTemplateNames((cfg.templates || []).map((t) => t.name));
      setThresholds(thr);

      const pat = patients.find((p) => p.id === visit.patient_id);
      if (pat?.latest_report?.vitals?.length) {
        setLastVitalsText(
          pat.latest_report.vitals
            .slice(0, 3)
            .map((v) => `${v.name} ${v.value}${v.unit ? ` ${v.unit}` : ""}`)
            .join(" · ")
        );
      }

      if (editMode) {
        const rep = await fetchVisitReport(token, visit.id);
        const initVals: FormValuesMap = {};
        for (const a of rep.answers || []) {
          initVals[a.key] = String(a.value);
        }
        for (const v of rep.vitals || []) {
          if (v.name.toLowerCase().includes("blood pressure") && v.value.includes("/")) {
            const [s, d] = v.value.split("/");
            initVals.bp_systolic = s.trim();
            initVals.bp_diastolic = d.replace(/[^\d.]/g, "").trim();
          } else if (v.name.toLowerCase().includes("pulse")) {
            initVals.pulse = v.value;
          } else if (v.name.toLowerCase().includes("spo2")) {
            initVals.spo2 = v.value;
          } else if (v.name.toLowerCase().includes("sugar")) {
            initVals.blood_sugar = v.value;
          } else if (v.name.toLowerCase().includes("weight")) {
            initVals.weight = v.value;
          } else if (v.name.toLowerCase().includes("temperature")) {
            initVals.temperature = v.value;
          }
        }
        setValues(initVals);
        setNotes(rep.notes || "");
        setInternalNotes(rep.internal_notes || "");
        setResultVersion(rep.version || 1);
      } else {
        const draft = await loadVisitDraft(visit.patient_id, visit.id);
        if (draft) {
          setValues(draft.values || {});
          setTempUnit(draft.tempUnit || "F");
          setNotes(draft.notes || "");
          setInternalNotes(draft.internalNotes || "");
          setPhotos(draft.photos || []);
          setSuppliesChecked(draft.suppliesChecked || initialSuppliesChecked);
          if (draft.step >= 2 && draft.step <= 6) {
            setStep(draft.step as 2 | 3 | 4 | 5 | 6);
          }
        }
      }
    } catch (e: unknown) {
      setLoadError(e instanceof Error ? e.message : "Could not load visit form");
    } finally {
      setLoading(false);
    }
  }, [token, visit.id, visit.patient_id, editMode, initialSuppliesChecked]);

  useEffect(() => {
    load();
  }, [load]);

  const vitalsFields = useMemo(
    () => fields.filter((f) => f.type === "number" || f.type === "scale"),
    [fields]
  );
  const checklistFields = useMemo(
    () => fields.filter((f) => f.type === "checklist" || f.type === "yes_no"),
    [fields]
  );
  const docFields = useMemo(
    () =>
      fields.filter(
        (f) =>
          f.type !== "number" &&
          f.type !== "scale" &&
          f.type !== "checklist" &&
          f.type !== "yes_no"
      ),
    [fields]
  );

  function setFieldValue(key: string, val: string | string[]) {
    setValues((prev) => ({ ...prev, [key]: val }));
  }

  async function handleSaveDraft(silent = false) {
    await saveVisitDraft({
      visitId: visit.id,
      patientId: visit.patient_id,
      step,
      values,
      suppliesChecked,
      tempUnit,
      notes,
      internalNotes,
      photos,
      updatedAt: new Date().toISOString(),
    });
    if (!silent) {
      setDraftMsg(getNurseStr(lang, "draftSaved"));
      setTimeout(() => setDraftMsg(""), 2500);
    }
  }

  async function compressAndAdd(assetUri: string) {
    if (photos.length >= 3) {
      setError("Maximum 3 photos allowed.");
      return;
    }
    const result = await ImageManipulator.manipulateAsync(
      assetUri,
      [{ resize: { width: 1600 } }],
      { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
    if (!result.base64) {
      setError("Could not read photo data.");
      return;
    }
    if (result.base64.length > 7_000_000) {
      setError("Photo exceeds 5 MB limit after compression.");
      return;
    }
    setPhotos((prev) => [
      ...prev,
      {
        uri: result.uri,
        file_name: `visit_${visit.id}_${prev.length + 1}.jpg`,
        content_type: "image/jpeg",
        data_base64: result.base64!,
      },
    ]);
  }

  async function handlePickPhoto() {
    setError("");
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError("Photo permission is required.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.9,
    });
    if (!res.canceled && res.assets[0]) {
      await compressAndAdd(res.assets[0].uri);
    }
  }

  async function handleTakePhoto() {
    setError("");
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setError("Camera permission is required.");
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.9 });
    if (!res.canceled && res.assets[0]) {
      await compressAndAdd(res.assets[0].uri);
    }
  }

  function handleNextStep() {
    setError("");
    if (step === 2) {
      const err = validateFieldsGroup(vitalsFields, values, tempUnit);
      if (err) {
        setError(err);
        return;
      }
      setStep(checklistFields.length > 0 ? 3 : docFields.length > 0 ? 4 : 5);
    } else if (step === 3) {
      const err = validateFieldsGroup(checklistFields, values, tempUnit);
      if (err) {
        setError(err);
        return;
      }
      setStep(4);
    } else if (step === 4) {
      const err = validateFieldsGroup(docFields, values, tempUnit);
      if (err) {
        setError(err);
        return;
      }
      setStep(5);
    } else if (step === 5) {
      if (handoverNote.trim()) {
        setVisitHandoverNote(token, visit.id, handoverNote.trim()).catch(() => {});
      }
      setStep(6);
    }
    handleSaveDraft(true).catch(() => {});
  }

  function handleBackStep() {
    setError("");
    if (step === 2) {
      onBack();
    } else if (step === 3) {
      setStep(2);
    } else if (step === 4) {
      setStep(checklistFields.length > 0 ? 3 : 2);
    } else if (step === 5) {
      setStep(4);
    } else if (step === 6) {
      setStep(5);
    }
  }

  function buildAnswersPayload(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = values[f.key];
      if (raw === undefined) continue;
      if (Array.isArray(raw)) {
        if (raw.length > 0) out[f.key] = raw;
        continue;
      }
      const trimmed = raw.trim();
      if (!trimmed) continue;
      out[f.key] = f.type === "number" || f.type === "scale" ? Number(trimmed) : trimmed;
    }
    return out;
  }

  async function executeSubmit() {
    if (busy) return;
    if (isEditingNow && !editReason.trim()) {
      setError("Please enter a short reason for editing this report.");
      return;
    }
    setError("");
    setBusy(true);

    const answers = buildAnswersPayload();
    const payload = {
      answers,
      temperature_unit: tempUnit,
      notes: notes.trim(),
      internal_notes: internalNotes.trim(),
      photos: photos.map((p) => ({
        file_name: p.file_name,
        content_type: p.content_type,
        data_base64: p.data_base64,
      })),
    };

    try {
      if (isEditingNow) {
        const res = await editNurseVisitReport(token, visit.id, {
          edit_reason: editReason.trim(),
          answers,
          temperature_unit: tempUnit,
          notes: notes.trim(),
          internal_notes: internalNotes.trim(),
        });
        setResultVersion(res.version);
        setQueuedOffline(false);
        setStep(7);
      } else if (!isOnline) {
        await enqueuePendingReport({
          visitId: visit.id,
          patientId: visit.patient_id,
          patientName: visit.patient_name,
          visitDate: visit.visit_date,
          visitTime: visit.visit_time,
          payload,
          queuedAt: new Date().toISOString(),
        });
        await clearVisitDraft(visit.patient_id, visit.id);
        await refreshPending();
        setQueuedOffline(true);
        setStep(7);
      } else {
        try {
          await submitVisitReport(token, visit.id, payload as never);
          await clearVisitDraft(visit.patient_id, visit.id);
          await refreshPending();
          const submitted = await fetchNurseReports(token, "submitted").catch(() => []);
          const meta = submitted.find((s) => s.visit_id === visit.id);
          setResultVersion(meta?.version || 1);
          setCanEditAfter(meta?.can_edit ?? true);
          setEditDeadline(meta?.edit_deadline || null);
          setQueuedOffline(false);
          setStep(7);
        } catch (err: unknown) {
          // Network failure -> queue offline cleanly
          if (err instanceof TypeError) {
            await enqueuePendingReport({
              visitId: visit.id,
              patientId: visit.patient_id,
              patientName: visit.patient_name,
              visitDate: visit.visit_date,
              visitTime: visit.visit_time,
              payload,
              queuedAt: new Date().toISOString(),
            });
            await clearVisitDraft(visit.patient_id, visit.id);
            await refreshPending();
            setQueuedOffline(true);
            setStep(7);
          } else {
            throw err;
          }
        }
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not submit visit report");
    } finally {
      setBusy(false);
    }
  }

  function confirmSubmit() {
    Alert.alert(
      isEditingNow ? "Save report changes?" : "Complete visit?",
      isEditingNow
        ? "A new report version will be saved and shared with the care team."
        : "This will submit the visit report and mark the visit complete.",
      [
        { text: "Cancel", style: "cancel" },
        { text: isEditingNow ? "Save changes" : "Complete & send", onPress: executeSubmit },
      ]
    );
  }

  // Done screen (Prototype 10)
  if (step === 7) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: nurseTheme.colors.background,
          padding: 20,
          justifyContent: "center",
        }}
      >
        <NurseSyncPill lang={lang} token={token} />
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
          <View
            style={{
              width: 84,
              height: 84,
              borderRadius: 42,
              backgroundColor: queuedOffline ? nurseTheme.colors.warnBg : nurseTheme.colors.okBg,
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 18,
            }}
          >
            {queuedOffline ? (
              <Clock size={38} color={nurseTheme.colors.warnText} />
            ) : (
              <CheckCircle2 size={42} color={nurseTheme.colors.okText} />
            )}
          </View>

          <Text
            style={{
              fontSize: 25,
              fontFamily: getNurseFont(lang, "extrabold"),
              fontWeight: "800",
              color: nurseTheme.colors.ink,
              textAlign: "center",
              marginBottom: 8,
            }}
          >
            {isEditingNow
              ? `Edited · v${resultVersion}`
              : getNurseStr(lang, "visitCompleted")}
          </Text>

          <Text
            style={{
              fontSize: 16,
              fontFamily: getNurseFont(lang, "regular"),
              color: nurseTheme.colors.muted,
              textAlign: "center",
              lineHeight: 23,
              marginBottom: 16,
              paddingHorizontal: 12,
            }}
          >
            {queuedOffline
              ? getNurseStr(lang, "savedOfflineQueued")
              : "The record has been saved and shared with the care team."}
          </Text>

          <View
            style={{
              backgroundColor: queuedOffline ? nurseTheme.colors.warnBg : nurseTheme.colors.okBg,
              borderRadius: nurseTheme.radii.pill,
              paddingHorizontal: 14,
              paddingVertical: 6,
              marginBottom: 16,
            }}
          >
            <Text
              style={{
                fontSize: 14,
                fontWeight: "700",
                color: queuedOffline ? nurseTheme.colors.warnText : nurseTheme.colors.okText,
              }}
            >
              {queuedOffline ? "Waiting to upload" : `Synced · v${resultVersion}`}
            </Text>
          </View>

          {!queuedOffline && canEditAfter ? (
            <TouchableOpacity
              onPress={() => {
                setIsEditingNow(true);
                setStep(6);
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                backgroundColor: nurseTheme.colors.lavender,
                borderRadius: nurseTheme.radii.control,
                paddingHorizontal: 18,
                minHeight: 48,
                marginBottom: 10,
              }}
            >
              <Edit3 size={17} color={nurseTheme.colors.primary} />
              <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.primary }}>
                {getNurseStr(lang, "editReport")}
                {editDeadline
                  ? ` (until ${(() => {
                      const dl = new Date(editDeadline);
                      const t = dl.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
                      return formatFriendlyDateTime(dl, t, lang);
                    })()})`
                  : ""}
              </Text>
            </TouchableOpacity>
          ) : !queuedOffline ? (
            <Text style={{ fontSize: 15, color: nurseTheme.colors.muted, marginBottom: 12 }}>
              {getNurseStr(lang, "askAdminToEdit")}
            </Text>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={onSubmitted}
          style={{
            backgroundColor: nurseTheme.colors.primary,
            borderRadius: nurseTheme.radii.control,
            minHeight: 52,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
            {getNurseStr(lang, "backToTodaysVisits")}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  const stepTitles: Record<2 | 3 | 4 | 5 | 6, string> = {
    2: "Vitals and observations",
    3: "Care checklist",
    4: "Visit documentation",
    5: getNurseStr(lang, "extrasStepTitle"),
    6: "Review and finish",
  };

  const completedChecklistCount = checklistFields.filter((f) => values[f.key] === "yes").length;

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
        <NurseSyncPill lang={lang} token={token} />

        {/* Stepper Header */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <TouchableOpacity
            onPress={handleBackStep}
            accessibilityLabel="Back"
            style={{
              width: 48,
              height: 48,
              borderRadius: 16,
              backgroundColor: nurseTheme.colors.surface,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ChevronLeft size={22} color={nurseTheme.colors.ink} />
          </TouchableOpacity>
          <Text
            style={{
              flex: 1,
              fontSize: 19,
              fontFamily: getNurseFont(lang, "extrabold"),
              fontWeight: "800",
              color: nurseTheme.colors.ink,
            }}
          >
            {stepTitles[step]}
          </Text>
          {!isEditingNow ? (
            <TouchableOpacity
              onPress={() => handleSaveDraft(false)}
              style={{
                backgroundColor: nurseTheme.colors.lavender,
                borderRadius: nurseTheme.radii.control,
                paddingHorizontal: 14,
                minHeight: 48,
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                {getNurseStr(lang, "saveDraft")}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* 6-segment progress bar */}
        <View style={{ flexDirection: "row", gap: 6, marginBottom: 14 }}>
          {[1, 2, 3, 4, 5, 6].map((seg) => (
            <View
              key={seg}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 3,
                backgroundColor:
                  seg <= step ? nurseTheme.colors.primary : nurseTheme.colors.lavender,
              }}
            />
          ))}
        </View>

        {draftMsg ? (
          <View
            style={{
              backgroundColor: nurseTheme.colors.okBg,
              borderRadius: 12,
              padding: 10,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.okText }}>
              {draftMsg}
            </Text>
          </View>
        ) : null}

        {templateNames.length > 0 ? (
          <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginBottom: 10 }}>
            Care templates: {templateNames.join(" + ")}
          </Text>
        ) : null}

        {loadError ? <ErrorState message={loadError} onRetry={load} /> : null}
        {loading ? (
          <LoadingState count={3} />
        ) : (
          <>
            {step === 2 ? (
              <>
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 16,
                    marginBottom: 12,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <TemplateFormRenderer
                    fields={vitalsFields}
                    values={values}
                    onChangeValue={setFieldValue}
                    tempUnit={tempUnit}
                    onChangeTempUnit={setTempUnit}
                    thresholds={thresholds}
                    lang={lang}
                  />
                </View>

                {lastVitalsText ? (
                  <Text style={{ fontSize: 14, color: nurseTheme.colors.muted, marginBottom: 6 }}>
                    Last recorded: {lastVitalsText}
                  </Text>
                ) : null}
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginBottom: 16 }}>
                  {getNurseStr(lang, "disclaimerNoDiagnose")}
                </Text>
              </>
            ) : null}

            {step === 3 ? (
              <View
                style={{
                  backgroundColor: nurseTheme.colors.surface,
                  borderRadius: nurseTheme.radii.card,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  paddingHorizontal: 16,
                  marginBottom: 16,
                  ...nurseTheme.shadow.card,
                }}
              >
                <TemplateFormRenderer
                  fields={checklistFields}
                  values={values}
                  onChangeValue={setFieldValue}
                  tempUnit={tempUnit}
                  thresholds={thresholds}
                  lang={lang}
                />
              </View>
            ) : null}

            {step === 4 ? (
              <>
                {docFields.length > 0 ? (
                  <View
                    style={{
                      backgroundColor: nurseTheme.colors.surface,
                      borderRadius: nurseTheme.radii.card,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      padding: 16,
                      marginBottom: 14,
                      ...nurseTheme.shadow.card,
                    }}
                  >
                    <TemplateFormRenderer
                      fields={docFields}
                      values={values}
                      onChangeValue={setFieldValue}
                      tempUnit={tempUnit}
                      thresholds={thresholds}
                      lang={lang}
                      photoCount={photos.length}
                      onPickPhoto={handlePickPhoto}
                    />
                  </View>
                ) : null}

                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 16,
                    marginBottom: 14,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: nurseTheme.colors.ink,
                      marginBottom: 8,
                    }}
                  >
                    Visit notes (shared with care team & patient)
                  </Text>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    numberOfLines={4}
                    placeholder="Observations during the visit..."
                    placeholderTextColor={nurseTheme.colors.muted}
                    style={{
                      backgroundColor: nurseTheme.colors.background,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      borderRadius: nurseTheme.radii.control,
                      padding: 12,
                      fontSize: 16,
                      minHeight: 100,
                      textAlignVertical: "top",
                      color: nurseTheme.colors.ink,
                      marginBottom: 14,
                    }}
                  />

                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: nurseTheme.colors.ink,
                      marginBottom: 8,
                    }}
                  >
                    Internal handover note (nurse & doctor only)
                  </Text>
                  <TextInput
                    value={internalNotes}
                    onChangeText={setInternalNotes}
                    multiline
                    numberOfLines={3}
                    placeholder="Optional internal note (hidden from patient & family)"
                    placeholderTextColor={nurseTheme.colors.muted}
                    style={{
                      backgroundColor: nurseTheme.colors.background,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      borderRadius: nurseTheme.radii.control,
                      padding: 12,
                      fontSize: 16,
                      minHeight: 84,
                      textAlignVertical: "top",
                      color: nurseTheme.colors.ink,
                      marginBottom: 14,
                    }}
                  />

                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: nurseTheme.colors.ink,
                      marginBottom: 8,
                    }}
                  >
                    Photos ({photos.length}/3)
                  </Text>
                  <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
                    <TouchableOpacity
                      onPress={handleTakePhoto}
                      style={{
                        flex: 1,
                        minHeight: 48,
                        borderRadius: nurseTheme.radii.control,
                        backgroundColor: nurseTheme.colors.lavender,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                      }}
                    >
                      <Camera size={18} color={nurseTheme.colors.primary} />
                      <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary }}>
                        Take photo
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={handlePickPhoto}
                      style={{
                        flex: 1,
                        minHeight: 48,
                        borderRadius: nurseTheme.radii.control,
                        borderWidth: 1,
                        borderColor: nurseTheme.colors.line,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                        Gallery
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {photos.length > 0 ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                      {photos.map((p, idx) => (
                        <View key={p.uri + idx} style={{ position: "relative" }}>
                          <Image
                            source={{ uri: p.uri }}
                            style={{ width: 88, height: 88, borderRadius: 12 }}
                          />
                          <TouchableOpacity
                            onPress={() =>
                              setPhotos((prev) => prev.filter((_, i) => i !== idx))
                            }
                            style={{
                              position: "absolute",
                              top: -6,
                              right: -6,
                              width: 28,
                              height: 28,
                              borderRadius: 14,
                              backgroundColor: nurseTheme.colors.badText,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Trash2 size={14} color="#FFFFFF" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
                <WoundPhotoComparisonCard token={token} patientId={visit.patient_id} lang={lang} />
              </>
            ) : null}

            {step === 5 ? (
              <View style={{ gap: 14, marginBottom: 16 }}>
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 16,
                    gap: 10,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <TouchableOpacity
                    accessibilityLabel={getNurseStr(lang, "addExtraTest")}
                    onPress={() => setShowExtraTestModal(true)}
                    style={{
                      minHeight: 48,
                      borderRadius: nurseTheme.radii.control,
                      backgroundColor: nurseTheme.colors.lavender,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 14,
                    }}
                  >
                    <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.primary }}>
                      {getNurseStr(lang, "addExtraTest")}
                    </Text>
                  </TouchableOpacity>
                  {extraTests.map((et) => (
                    <View
                      key={et.id}
                      style={{
                        borderTopWidth: 1,
                        borderTopColor: nurseTheme.colors.line,
                        paddingTop: 8,
                      }}
                    >
                      <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                        {et.test_name}{et.result_value !== null ? ` · ${et.result_value} ${et.unit}` : ` · ${et.status}`}
                      </Text>
                      <Text style={{ fontSize: 14, color: nurseTheme.colors.muted }}>
                        {et.interpretation}
                      </Text>
                    </View>
                  ))}
                </View>

                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 16,
                    gap: 10,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <TouchableOpacity
                    accessibilityLabel={getNurseStr(lang, "addExtraItems")}
                    onPress={() => setShowExtraItemModal(true)}
                    style={{
                      minHeight: 48,
                      borderRadius: nurseTheme.radii.control,
                      backgroundColor: nurseTheme.colors.lavender,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 14,
                    }}
                  >
                    <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.primary }}>
                      {getNurseStr(lang, "addExtraItems")}
                    </Text>
                  </TouchableOpacity>
                  {extraItems.length > 0 ? (
                    <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                      {getNurseStr(lang, "extraItemsSummary", {
                        amount: extraItems.reduce((acc, x) => acc + x.total, 0),
                      })}
                    </Text>
                  ) : null}
                </View>

                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 16,
                    gap: 8,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                    {getNurseStr(lang, "handoverNoteTitle")}
                  </Text>
                  <TextInput
                    value={handoverNote}
                    onChangeText={setHandoverNote}
                    placeholder="Short handover note for the next nurse"
                    multiline
                    style={{
                      minHeight: 72,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      borderRadius: nurseTheme.radii.control,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 16,
                      color: nurseTheme.colors.ink,
                      textAlignVertical: "top",
                    }}
                  />
                </View>
              </View>
            ) : null}

            {step === 6 ? (
              <>
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 18,
                    marginBottom: 16,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 }}>
                    <View
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 24,
                        backgroundColor: nurseTheme.colors.lavender,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.primary }}>
                        {getInitials(visit.patient_name)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
                        {visit.patient_name}
                      </Text>
                      <Text style={{ fontSize: 14.5, color: nurseTheme.colors.muted }}>
                        {formatFriendlyDateTime(visit.visit_date, visit.visit_time, lang)}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      paddingVertical: 12,
                      borderTopWidth: 1,
                      borderTopColor: nurseTheme.colors.line,
                    }}
                  >
                    <Text style={{ fontSize: 15.5, color: nurseTheme.colors.muted }}>BP</Text>
                    <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {values.bp_systolic && values.bp_diastolic
                        ? `${values.bp_systolic}/${values.bp_diastolic} mmHg`
                        : "Recorded in template"}
                    </Text>
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      paddingVertical: 12,
                      borderTopWidth: 1,
                      borderTopColor: nurseTheme.colors.line,
                    }}
                  >
                    <Text style={{ fontSize: 15.5, color: nurseTheme.colors.muted }}>Checklist</Text>
                    <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {completedChecklistCount} of {checklistFields.length} complete
                    </Text>
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      paddingVertical: 12,
                      borderTopWidth: 1,
                      borderTopColor: nurseTheme.colors.line,
                    }}
                  >
                    <Text style={{ fontSize: 15.5, color: nurseTheme.colors.muted }}>Notes</Text>
                    <Text
                      numberOfLines={1}
                      style={{ flex: 1, textAlign: "right", marginLeft: 12, fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.ink }}
                    >
                      {notes.trim() || "No notes added"}
                    </Text>
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      paddingVertical: 12,
                      borderTopWidth: 1,
                      borderTopColor: nurseTheme.colors.line,
                    }}
                  >
                    <Text style={{ fontSize: 15.5, color: nurseTheme.colors.muted }}>Photos</Text>
                    <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {photos.length} attached
                    </Text>
                  </View>
                </View>

                {isEditingNow ? (
                  <View
                    style={{
                      backgroundColor: nurseTheme.colors.surface,
                      borderRadius: nurseTheme.radii.card,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      padding: 16,
                      marginBottom: 16,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: "700",
                        color: nurseTheme.colors.ink,
                        marginBottom: 8,
                      }}
                    >
                      Reason for edit *
                    </Text>
                    <TextInput
                      value={editReason}
                      onChangeText={setEditReason}
                      placeholder="e.g. Corrected BP reading"
                      placeholderTextColor={nurseTheme.colors.muted}
                      style={{
                        backgroundColor: nurseTheme.colors.background,
                        borderWidth: 1,
                        borderColor: nurseTheme.colors.line,
                        borderRadius: nurseTheme.radii.control,
                        paddingHorizontal: 14,
                        paddingVertical: 12,
                        fontSize: 16,
                        minHeight: 48,
                        color: nurseTheme.colors.ink,
                      }}
                    />
                  </View>
                ) : null}
              </>
            ) : null}

            {error ? (
              <View
                style={{
                  backgroundColor: nurseTheme.colors.badBg,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.badText,
                  borderRadius: nurseTheme.radii.control,
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: nurseTheme.colors.badText }}>
                  {error}
                </Text>
              </View>
            ) : null}

            {step < 6 ? (
              <TouchableOpacity
                onPress={handleNextStep}
                style={{
                  backgroundColor: nurseTheme.colors.primary,
                  borderRadius: nurseTheme.radii.control,
                  minHeight: 52,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
                  {step === 2
                    ? "Continue to checklist"
                    : step === 3
                    ? "Continue to notes"
                    : step === 4
                    ? `Continue to ${getNurseStr(lang, "extrasStepTitle").toLowerCase()}`
                    : "Review and finish"}
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                disabled={busy}
                onPress={confirmSubmit}
                style={{
                  backgroundColor: nurseTheme.colors.primary,
                  borderRadius: nurseTheme.radii.control,
                  minHeight: 52,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  opacity: busy ? 0.6 : 1,
                }}
              >
                {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
                  {busy
                    ? "Submitting..."
                    : isEditingNow
                    ? "Save edited report"
                    : getNurseStr(lang, "completeVisit")}
                </Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>

      <AddExtraTestModal
        visible={showExtraTestModal}
        token={token}
        visitId={visit.id}
        patientId={visit.patient_id}
        lang={lang}
        onClose={() => setShowExtraTestModal(false)}
        onSaved={(item) => setExtraTests((prev) => [...prev, item])}
      />
      <AddExtraItemModal
        visible={showExtraItemModal}
        token={token}
        visitId={visit.id}
        lang={lang}
        onClose={() => setShowExtraItemModal(false)}
        onSaved={(item) => setExtraItems((prev) => [...prev, item])}
      />
    </View>
  );
}
