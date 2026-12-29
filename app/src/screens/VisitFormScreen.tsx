import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Lock,
  Mic,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
} from "lucide-react-native";
import {
  CareTemplateField,
  ClinicalThreshold,
  createNurseExtraChargesPaymentLink,
  editNurseVisitReport,
  ExtraChargesPaymentLinkResponse,
  ExtraTestItem,
  fetchClinicalThresholds,
  fetchNurseReports,
  fetchVisitForm,
  fetchVisitReport,
  getNurseExtraChargesPaymentStatus,
  NurseVisit,
  setVisitHandoverNote,
  submitVisitReport,
  translateNurseNotePreview,
  VisitExtraItemRecord,
} from "../api";
import { ErrorState, LoadingState } from "../components/States";
import { AddExtraItemModal } from "../components/nurse/AddExtraItemModal";
import { AddExtraTestModal } from "../components/nurse/AddExtraTestModal";
import { VisitStepHeader } from "../components/nurse/VisitStepHeader";
import { FormValuesMap, isFieldVisible } from "../components/nurse/TemplateFormRenderer";
import { AppLang, getNurseStr } from "../i18n";
import {
  clearVisitDraft,
  enqueuePendingReport,
  loadVisitDraft,
  saveVisitDraft,
  useNurseConnectivity,
} from "../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../theme";
import { useVoiceDictation } from "../utils/voiceInput";

interface PhotoItem {
  uri: string;
  file_name: string;
  content_type: string;
  data_base64: string;
}

const SKIP_REASONS = ["Patient refused", "Not needed today", "Device not available"];

function formatRangeVal(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1)));
}

function getEffectiveNormalRange(
  f: CareTemplateField,
  thresholds: ClinicalThreshold[],
  tempUnit: "F" | "C"
): { min: number | null; max: number | null } {
  let nmin: number | null = f.normalMin ?? null;
  let nmax: number | null = f.normalMax ?? null;
  if (nmin === null && nmax === null && thresholds.length > 0) {
    const cfg = thresholds.find((t) => t.vital_key === f.key);
    if (cfg) {
      nmin = cfg.low_threshold;
      nmax = cfg.high_threshold;
    }
  }
  if (f.key === "temperature" && tempUnit === "C" && nmin !== null && nmax !== null) {
    nmin = Number((((nmin - 32) * 5) / 9).toFixed(1));
    nmax = Number((((nmax - 32) * 5) / 9).toFixed(1));
  }
  return { min: nmin, max: nmax };
}

function getVitalStatusBadge(
  f: CareTemplateField,
  rawVal: string | undefined,
  nmin: number | null,
  nmax: number | null,
  tempUnit: "F" | "C"
): { label: string; kind: "ok" | "high" | "low"; unusual: boolean } | null {
  const s = String(rawVal || "").trim();
  if (!s) return null;
  const num = Number(s);
  if (Number.isNaN(num)) return null;

  let unusual = false;
  if (f.key === "temperature") {
    if (tempUnit === "F" && (num < 85 || num > 112)) unusual = true;
    if (tempUnit === "C" && (num < 30 || num > 45)) unusual = true;
  } else {
    if (f.min !== undefined && num < f.min) unusual = true;
    if (f.max !== undefined && num > f.max) unusual = true;
  }
  if (!unusual && f.last_value) {
    const prev = Number(f.last_value);
    if (!Number.isNaN(prev) && prev > 0 && Math.abs(num - prev) / prev >= 0.45) {
      unusual = true;
    }
  }

  if (nmin !== null && nmax !== null) {
    if (num < nmin) return { label: "Lower than normal", kind: "low", unusual };
    if (num > nmax) return { label: "Higher than normal", kind: "high", unusual };
    return { label: "In range", kind: "ok", unusual };
  }
  if (unusual) return { label: "Check reading", kind: "high", unusual: true };
  return null;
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
  // Steps 2..5 match the 5-step header: 1=Before (VisitDetailScreen), 2=Vitals, 3=Checkups, 4=Notes, 5=Extras; 6=Done
  const [step, setStep] = useState<2 | 3 | 4 | 5 | 6>(2);
  const [fields, setFields] = useState<CareTemplateField[]>([]);
  const [templateNames, setTemplateNames] = useState<string[]>([]);
  const [thresholds, setThresholds] = useState<ClinicalThreshold[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [values, setValues] = useState<FormValuesMap>({});
  const [skippedKeys, setSkippedKeys] = useState<Record<string, boolean>>({});
  const [skippedReasons, setSkippedReasons] = useState<Record<string, string>>({});
  const [tempUnit, setTempUnit] = useState<"F" | "C">("F");

  const [notes, setNotes] = useState("");
  const [notesLang, setNotesLang] = useState("en");
  const [translateTarget, setTranslateTarget] = useState<AppLang | null>(null);
  const [translatedPreview, setTranslatedPreview] = useState("");
  const [translating, setTranslating] = useState(false);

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
  const [isEditingNow] = useState(editMode);

  const [extraPayLink, setExtraPayLink] = useState<ExtraChargesPaymentLinkResponse | null>(null);
  const [extraPayBusy, setExtraPayBusy] = useState(false);
  const [extraPayChecking, setExtraPayChecking] = useState(false);
  const [extraPaySettled, setExtraPaySettled] = useState(visit.charges_status === "SETTLED");
  const [extraPayError, setExtraPayError] = useState("");
  const [extraPayInput, setExtraPayInput] = useState("");

  const { isOnline, refreshPending } = useNurseConnectivity(token);

  const visitVoice = useVoiceDictation({
    token,
    lang: "auto",
    onTranscript: (text, detectedLang) => {
      setNotes((prev) => (prev ? `${prev.trim()} ${text}` : text));
      if (detectedLang) setNotesLang(detectedLang);
    },
  });

  const handoverVoice = useVoiceDictation({
    token,
    lang: "auto",
    onTranscript: (text) => {
      setHandoverNote((prev) => (prev ? `${prev.trim()} ${text}` : text));
    },
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [cfg, thr] = await Promise.all([
        fetchVisitForm(token, visit.patient_id),
        fetchClinicalThresholds(token).catch(() => [] as ClinicalThreshold[]),
      ]);
      setFields(cfg.fields || []);
      setTemplateNames((cfg.templates || []).map((t: { name: string }) => t.name));
      setThresholds(thr);

      if (editMode) {
        const rep = await fetchVisitReport(token, visit.id);
        const initVals: FormValuesMap = {};
        for (const v of rep.vitals || []) {
          const val = String(v.value || "");
          if (v.name.toLowerCase().includes("blood pressure")) {
            const parts = val.split("/");
            if (parts[0]) initVals.bp_systolic = parts[0].trim();
            if (parts[1]) initVals.bp_diastolic = parts[1].trim();
          } else {
            const matchedField = (cfg.fields || []).find(
              (f) => f.label.toLowerCase() === v.name.toLowerCase()
            );
            if (matchedField) {
              initVals[matchedField.key] = val;
            }
          }
        }
        for (const a of rep.answers || []) {
          if (a.key && a.value !== undefined) {
            initVals[a.key] = Array.isArray(a.value) ? a.value : String(a.value);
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
          if (draft.step >= 2 && draft.step <= 5) {
            setStep(draft.step as 2 | 3 | 4 | 5);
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

  // Auto-save draft whenever form data changes
  useEffect(() => {
    if (loading || step === 6 || isEditingNow) return;
    const t = setTimeout(() => {
      saveVisitDraft({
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
      }).catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  }, [loading, step, isEditingNow, visit.id, visit.patient_id, values, suppliesChecked, tempUnit, notes, internalNotes, photos]);

  // Live translation preview when nurse picks a "Translate to" language
  useEffect(() => {
    if (!translateTarget || !notes.trim()) {
      setTranslatedPreview("");
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setTranslating(true);
      try {
        const res = await translateNurseNotePreview(token, notes.trim(), translateTarget, notesLang);
        if (!cancelled) setTranslatedPreview(res.translated_text || notes.trim());
      } catch {
        if (!cancelled) setTranslatedPreview(notes.trim());
      } finally {
        if (!cancelled) setTranslating(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, notes, notesLang, translateTarget]);

  const vitalsFields = useMemo(
    () =>
      fields.filter(
        (f) => f.type === "number" || f.type === "number_pair" || f.type === "scale"
      ),
    [fields]
  );

  const checkupFields = useMemo(
    () =>
      fields.filter(
        (f) =>
          f.type !== "number" &&
          f.type !== "number_pair" &&
          f.type !== "scale" &&
          f.type !== "photo" &&
          f.visibility !== "internal" &&
          f.key !== "visit_summary_note"
      ),
    [fields]
  );

  const groupedCheckups = useMemo(() => {
    const groups: { section: string; items: CareTemplateField[] }[] = [];
    for (const f of checkupFields) {
      if (!isFieldVisible(f, values)) continue;
      const sec = (f.section || "CHECKUPS").toUpperCase();
      const existing = groups.find((g) => g.section === sec);
      if (existing) existing.items.push(f);
      else groups.push({ section: sec, items: [f] });
    }
    return groups;
  }, [checkupFields, values]);

  function setFieldValue(key: string, val: string | string[]) {
    setSkippedKeys((prev) => ({ ...prev, [key]: false }));
    setValues((prev) => ({ ...prev, [key]: val }));
  }

  function toggleSkipField(key: string) {
    setSkippedKeys((prev) => {
      const next = !prev[key];
      if (next) {
        setValues((v) => {
          const copy = { ...v };
          delete copy[key];
          return copy;
        });
      }
      return { ...prev, [key]: next };
    });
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
      setDraftMsg("Saved");
      setTimeout(() => setDraftMsg(""), 2000);
    }
  }

  async function compressAndAdd(assetUri: string) {
    try {
      const manip = await ImageManipulator.manipulateAsync(
        assetUri,
        [{ resize: { width: 1200 } }],
        { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );
      if (!manip.base64) {
        setError("Could not process photo.");
        return;
      }
      setPhotos((prev) => [
        ...prev.slice(0, 2),
        {
          uri: manip.uri,
          file_name: `visit_photo_${prev.length + 1}.jpg`,
          content_type: "image/jpeg",
          data_base64: manip.base64 as string,
        },
      ]);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not attach photo");
    }
  }

  async function handlePickPhoto() {
    setError("");
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError("Photo permission is required.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (!res.canceled && res.assets[0]) await compressAndAdd(res.assets[0].uri);
  }

  async function handleTakePhoto() {
    setError("");
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setError("Camera permission is required.");
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.9 });
    if (!res.canceled && res.assets[0]) await compressAndAdd(res.assets[0].uri);
  }

  function handleBackStep() {
    setError("");
    if (step === 2) onBack();
    else if (step === 3) setStep(2);
    else if (step === 4) setStep(checkupFields.length > 0 ? 3 : 2);
    else if (step === 5) setStep(4);
    else onSubmitted();
  }

  function handleNextStep() {
    setError("");
    if (step === 2) setStep(checkupFields.length > 0 ? 3 : 4);
    else if (step === 3) setStep(4);
    else if (step === 4) {
      if (handoverNote.trim()) {
        setVisitHandoverNote(token, visit.id, handoverNote.trim()).catch(() => {});
      }
      setStep(5);
    }
    handleSaveDraft(true).catch(() => {});
  }

  function buildAnswersPayload(): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    for (const f of fields) {
      if (!isFieldVisible(f, values)) continue;
      if (skippedKeys[f.key]) continue;
      const raw = values[f.key];
      if (raw === undefined) continue;
      if (Array.isArray(raw)) {
        if (raw.length > 0) out[f.key] = raw.join(", ");
      } else {
        const s = raw.trim();
        if (!s) continue;
        if (f.type === "number" || f.type === "scale") {
          const n = Number(s);
          if (!Number.isNaN(n)) out[f.key] = n;
        } else {
          out[f.key] = s;
        }
      }
    }
    return out;
  }

  async function executeSubmit() {
    if (busy) return;
    if (isEditingNow && !editReason.trim()) {
      setError("Please add a brief reason for editing the report.");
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
      notes_lang: notesLang,
      notes_translated_text: translatedPreview.trim() || undefined,
      notes_translated_lang: translateTarget || undefined,
      skipped_reasons: skippedReasons,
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
        setStep(6);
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
        setStep(6);
      } else {
        try {
          await submitVisitReport(token, visit.id, payload);
          await clearVisitDraft(visit.patient_id, visit.id);
          await refreshPending();
          const submitted = await fetchNurseReports(token, "submitted").catch(() => []);
          const meta = submitted.find((s) => s.visit_id === visit.id);
          setResultVersion(meta?.version || 1);
          setCanEditAfter(meta?.can_edit ?? true);
          setEditDeadline(meta?.edit_deadline || null);
          setQueuedOffline(false);
          setStep(6);
        } catch (err: unknown) {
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
            setStep(6);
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
        : "Anything left empty will show \"Not done\" in the report. Submit now?",
      [
        { text: "Cancel", style: "cancel" },
        { text: isEditingNow ? "Save changes" : "Review and finish", onPress: executeSubmit },
      ]
    );
  }

  const vitalsEnteredCount = useMemo(
    () =>
      vitalsFields.filter((f) => {
        if (skippedKeys[f.key]) return false;
        const v = values[f.key];
        return typeof v === "string" && v.trim() !== "";
      }).length,
    [vitalsFields, values, skippedKeys]
  );

  const checkupsAnsweredCount = useMemo(
    () =>
      checkupFields.filter((f) => {
        const v = values[f.key];
        return Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.trim() !== "";
      }).length,
    [checkupFields, values]
  );

  const totalExtraCost = useMemo(() => {
    const testsSum = extraTests.reduce((acc, t) => acc + Number(t.price || 0), 0);
    const itemsSum = extraItems.reduce((acc, i) => acc + Number(i.total || 0), 0);
    return testsSum + itemsSum;
  }, [extraTests, extraItems]);

  useEffect(() => {
    if (totalExtraCost > 0) {
      setExtraPayInput(String(totalExtraCost));
    }
  }, [totalExtraCost]);

  const effectivePayAmount = useMemo(() => {
    const parsed = Math.round(Number(extraPayInput));
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    return totalExtraCost;
  }, [extraPayInput, totalExtraCost]);

  useEffect(() => {
    if (extraPayLink && effectivePayAmount !== extraPayLink.amount_rupees) {
      setExtraPayLink(null);
      setExtraPaySettled(false);
    }
  }, [effectivePayAmount, extraPayLink]);

  useEffect(() => {
    if (!extraPayLink || extraPaySettled || isEditingNow || effectivePayAmount <= 0) return;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const res = await getNurseExtraChargesPaymentStatus(
          token,
          visit.id,
          extraPayLink.payment_link_id
        );
        if (active && res.settled) {
          setExtraPaySettled(true);
          setExtraPayError("");
        }
      } catch {
        // ignore transient poll errors
      }
    }, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [extraPayLink, extraPaySettled, isEditingNow, effectivePayAmount, token, visit.id]);

  const handleGenerateExtraPayLink = async () => {
    if (effectivePayAmount <= 0) {
      setExtraPayError("Please enter a valid extra charge amount (₹) first.");
      return;
    }
    setExtraPayBusy(true);
    setExtraPayError("");
    try {
      const res = await createNurseExtraChargesPaymentLink(
        token,
        visit.id,
        effectivePayAmount
      );
      setExtraPayLink(res);
    } catch (e: unknown) {
      setExtraPayError(e instanceof Error ? e.message : "Could not generate Razorpay QR");
    } finally {
      setExtraPayBusy(false);
    }
  };

  const handleCheckExtraPayStatus = async () => {
    setExtraPayChecking(true);
    setExtraPayError("");
    try {
      const res = await getNurseExtraChargesPaymentStatus(
        token,
        visit.id,
        extraPayLink?.payment_link_id
      );
      if (res.settled) {
        setExtraPaySettled(true);
      } else {
        setExtraPayError("Payment not received yet. Ask patient to scan QR or pay via Razorpay link.");
      }
    } catch (e: unknown) {
      setExtraPayError(e instanceof Error ? e.message : "Could not check payment status");
    } finally {
      setExtraPayChecking(false);
    }
  };

  const showExtraPayCard =
    !isEditingNow &&
    (totalExtraCost > 0 || extraTests.length > 0 || extraItems.length > 0 || extraPayLink !== null);
  const paymentBlocked =
    !isEditingNow && (totalExtraCost > 0 || effectivePayAmount > 0) && !extraPaySettled;

  const templateBannerText = templateNames.length > 0 ? templateNames.join(" + ") : "General";

  if (step === 6) {
    return (
      <View style={[styles.root, { justifyContent: "center", padding: 24, alignItems: "center" }]}>
        <View style={styles.doneCard}>
          <View style={styles.doneIcon}>
            {queuedOffline ? (
              <Clock size={32} color="#92400E" />
            ) : (
              <CheckCircle2 size={32} color="#14693A" />
            )}
          </View>
          <Text style={styles.doneTitle}>
            {queuedOffline
              ? "Saved offline"
              : isEditingNow
                ? "Report updated"
                : "Visit completed"}
          </Text>
          <Text style={styles.doneSub}>
            {queuedOffline
              ? "Your report is saved on this phone and will sync automatically when the internet returns."
              : `Version ${resultVersion} saved.${canEditAfter && editDeadline ? " You can still edit if needed." : ""}`}
          </Text>
          <TouchableOpacity onPress={onSubmitted} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Back to Today</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const stepTitles: Record<2 | 3 | 4 | 5, string> = {
    2: "Vitals",
    3: "Checkups",
    4: "Notes and photos",
    5: "Extras and review",
  };

  return (
    <View style={styles.root}>
      <VisitStepHeader
        title={stepTitles[step]}
        currentStep={step}
        onBack={handleBackStep}
        onSaveDraft={() => handleSaveDraft(false)}
        draftMsg={draftMsg}
        isOffline={!isOnline}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 12 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Care Template Pill */}
        <View style={styles.templateBanner}>
          <Text style={styles.templateBannerLabel}>CARE TEMPLATE</Text>
          <Text style={styles.templateBannerValue} numberOfLines={1}>
            {templateBannerText}
          </Text>
        </View>

        {loadError ? <ErrorState message={loadError} onRetry={load} /> : null}
        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : (
          <>
            {/* STEP 2: VITALS */}
            {step === 2 ? (
              <>
                <View style={styles.card}>
                  {vitalsFields.map((f, idx) => {
                    const rawVal = typeof values[f.key] === "string" ? (values[f.key] as string) : "";
                    const isSkipped = !!skippedKeys[f.key];
                    const unitDisplay = f.key === "temperature" ? `°${tempUnit}` : f.unit || "";
                    const rng = getEffectiveNormalRange(f, thresholds, tempUnit);
                    const statusBadge = isSkipped
                      ? null
                      : getVitalStatusBadge(f, rawVal, rng.min, rng.max, tempUnit);
                    const minHint =
                      f.key === "temperature"
                        ? tempUnit === "C"
                          ? "30 – 45"
                          : "85 – 112"
                        : f.min !== undefined && f.max !== undefined
                          ? `${f.min} – ${f.max}`
                          : "";

                    return (
                      <View
                        key={f.key}
                        style={[
                          styles.vitalBlock,
                          idx > 0 && { borderTopWidth: 1, borderTopColor: "#EFEAF8", paddingTop: 14 },
                        ]}
                      >
                        <View style={styles.vitalHeaderRow}>
                          <View style={{ flex: 1, flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                            <Text style={styles.vitalLabel}>{f.label}</Text>
                            {unitDisplay ? <Text style={styles.vitalUnit}>({unitDisplay})</Text> : null}
                          </View>

                          {f.key === "temperature" ? (
                            <View style={styles.unitToggleWrap}>
                              {(["F", "C"] as const).map((u) => (
                                <TouchableOpacity
                                  key={u}
                                  onPress={() => setTempUnit(u)}
                                  style={[
                                    styles.unitToggleBtn,
                                    tempUnit === u && styles.unitToggleBtnActive,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.unitToggleText,
                                      tempUnit === u && { color: "#FFFFFF" },
                                    ]}
                                  >
                                    °{u}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          ) : null}

                          <TouchableOpacity
                            onPress={() => toggleSkipField(f.key)}
                            style={[styles.skipBtn, isSkipped && styles.skipBtnActive]}
                          >
                            <Text style={[styles.skipBtnText, isSkipped && { color: "#FFFFFF" }]}>
                              {isSkipped ? "Skipped" : "Skip"}
                            </Text>
                          </TouchableOpacity>
                        </View>

                        {isSkipped ? (
                          <View style={{ gap: 6, marginTop: 6 }}>
                            <Text style={styles.skippedHint}>Skipped (will show "Not done" in report)</Text>
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                              {SKIP_REASONS.map((r) => {
                                const sel = skippedReasons[f.key] === r;
                                return (
                                  <TouchableOpacity
                                    key={r}
                                    onPress={() =>
                                      setSkippedReasons((prev) => ({
                                        ...prev,
                                        [f.key]: sel ? "" : r,
                                      }))
                                    }
                                    style={[styles.reasonChip, sel && styles.reasonChipActive]}
                                  >
                                    <Text
                                      style={[styles.reasonChipText, sel && { color: "#FFFFFF" }]}
                                    >
                                      {r}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          </View>
                        ) : f.type === "scale" ? (
                          <View style={{ marginTop: 8 }}>
                            <View style={styles.scaleGrid}>
                              {Array.from(
                                { length: (f.max ?? 10) - (f.min ?? 0) + 1 },
                                (_, i) => (f.min ?? 0) + i
                              ).map((num) => {
                                const active = rawVal === String(num);
                                return (
                                  <TouchableOpacity
                                    key={num}
                                    onPress={() => setFieldValue(f.key, active ? "" : String(num))}
                                    style={[styles.scaleCell, active && styles.scaleCellActive]}
                                  >
                                    <Text
                                      style={[styles.scaleCellText, active && { color: "#FFFFFF" }]}
                                    >
                                      {num}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                            {f.hint ? <Text style={styles.scaleHint}>{f.hint}</Text> : null}
                          </View>
                        ) : (
                          <View style={styles.inputBoxRow}>
                            <TextInput
                              value={rawVal}
                              onChangeText={(txt) => setFieldValue(f.key, txt)}
                              placeholder="Enter value"
                              placeholderTextColor="#9CA3AF"
                              keyboardType="decimal-pad"
                              style={styles.numberInput}
                            />
                            {minHint ? <Text style={styles.rangeHintText}>{minHint}</Text> : null}
                          </View>
                        )}

                        {!isSkipped ? (
                          <View style={styles.chipsRow}>
                            {rng.min !== null && rng.max !== null ? (
                              <View style={styles.normalChip}>
                                <Text style={styles.normalChipText}>
                                  Normal {formatRangeVal(rng.min)}–{formatRangeVal(rng.max)}
                                </Text>
                              </View>
                            ) : null}
                            {f.last_value ? (
                              <View style={styles.lastChip}>
                                <Text style={styles.lastChipText}>
                                  Last visit {f.last_value}
                                  {f.last_unit ? ` ${f.last_unit}` : ""}
                                </Text>
                              </View>
                            ) : null}
                            {statusBadge ? (
                              <View
                                style={[
                                  styles.statusChip,
                                  {
                                    backgroundColor:
                                      statusBadge.kind === "ok" ? "#E6F6EC" : "#FDE8E6",
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.statusChipText,
                                    {
                                      color: statusBadge.kind === "ok" ? "#14693A" : "#B3261E",
                                    },
                                  ]}
                                >
                                  {statusBadge.label}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : null}

                        {statusBadge?.unusual ? (
                          <View style={styles.unusualWarn}>
                            <AlertTriangle size={14} color="#92400E" />
                            <Text style={styles.unusualWarnText}>
                              This value looks unusual. Please measure again.
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>

                <View style={styles.softNotice}>
                  <Text style={styles.softNoticeText}>
                    Every box is optional. Anything you skip will show "Not done" in the report. If a
                    value looks very unusual, the app will ask you to measure again.
                  </Text>
                </View>

                <TouchableOpacity onPress={handleNextStep} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>
                    {checkupFields.length > 0 ? "Continue to checkups" : "Continue to notes"}
                  </Text>
                </TouchableOpacity>
                <Text style={styles.disclaimerText}>VivoQuest does not diagnose conditions.</Text>
              </>
            ) : null}

            {/* STEP 3: CHECKUPS */}
            {step === 3 ? (
              <>
                <View style={styles.softNotice}>
                  <Text style={styles.softNoticeText}>
                    These questions come from this patient's care plan. A patient with a different
                    condition gets different questions automatically. Choose one answer, or leave a
                    question as "Not checked".
                  </Text>
                </View>

                {groupedCheckups.map((grp) => (
                  <View key={grp.section} style={styles.card}>
                    <Text style={styles.groupHeader}>{grp.section}</Text>
                    {grp.items.map((f, idx) => {
                      const val = typeof values[f.key] === "string" ? (values[f.key] as string) : "";
                      const isYesNo =
                        f.type === "yes_no" || f.type === "yes_no_unknown" || f.type === "checklist";
                      const options = isYesNo
                        ? [
                            { key: "yes", label: "Yes" },
                            { key: "no", label: "No" },
                            { key: "unknown", label: "Not checked" },
                          ]
                        : (f.choices || []).map((c) => ({ key: c, label: c }));

                      return (
                        <View
                          key={f.key}
                          style={[
                            { paddingVertical: 10 },
                            idx > 0 && { borderTopWidth: 1, borderTopColor: "#EFEAF8" },
                          ]}
                        >
                          <Text style={styles.questionText}>{f.question || f.label}</Text>
                          {f.hint ? <Text style={styles.questionHint}>{f.hint}</Text> : null}

                          {options.length > 0 ? (
                            <View style={styles.answerBtnRow}>
                              {options.map((opt) => {
                                const selected = val.toLowerCase() === opt.key.toLowerCase();
                                return (
                                  <TouchableOpacity
                                    key={opt.key}
                                    onPress={() =>
                                      setFieldValue(f.key, selected ? "" : opt.key)
                                    }
                                    style={[
                                      styles.answerBtn,
                                      selected && styles.answerBtnActive,
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.answerBtnText,
                                        selected && { color: "#FFFFFF" },
                                      ]}
                                    >
                                      {opt.label}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          ) : (
                            <TextInput
                              value={val}
                              onChangeText={(txt) => setFieldValue(f.key, txt)}
                              placeholder="Optional answer..."
                              placeholderTextColor="#9CA3AF"
                              style={styles.textFieldInput}
                            />
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}

                <TouchableOpacity onPress={handleNextStep} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>Continue to notes</Text>
                </TouchableOpacity>
              </>
            ) : null}

            {/* STEP 4: NOTES AND PHOTOS */}
            {step === 4 ? (
              <>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Visit notes</Text>
                  <Text style={styles.cardSub}>Shared with the care team and the patient.</Text>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    placeholder="Write or speak what you saw during the visit..."
                    placeholderTextColor="#9CA3AF"
                    style={styles.notesInput}
                  />

                  <View style={styles.voiceRow}>
                    <TouchableOpacity
                      onPress={() =>
                        visitVoice.listening ? visitVoice.stopListening() : visitVoice.startListening()
                      }
                      accessibilityLabel="Speak visit notes"
                      style={[
                        styles.micBtn,
                        visitVoice.listening && { backgroundColor: "#DC2626" },
                      ]}
                    >
                      <Mic size={20} color="#FFFFFF" />
                    </TouchableOpacity>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.voiceTitle}>
                        {visitVoice.listening
                          ? "Listening... tap to stop"
                          : visitVoice.processing
                            ? "Writing it down..."
                            : "Speak in any language"}
                      </Text>
                      <Text style={styles.voiceSub}>
                        VivoQuest detects your language automatically. No audio is kept.
                      </Text>
                    </View>
                  </View>

                  {visitVoice.permissionDenied ? (
                    <View style={styles.permDeniedBox}>
                      <Text style={styles.permDeniedText}>Allow the microphone for VivoQuest</Text>
                      <TouchableOpacity onPress={visitVoice.openSettings} style={styles.openSettingsBtn}>
                        <Text style={styles.openSettingsText}>Open settings</Text>
                      </TouchableOpacity>
                    </View>
                  ) : visitVoice.voiceError ? (
                    <Text style={styles.voiceErrText}>{visitVoice.voiceError}</Text>
                  ) : null}

                  {/* Translate to chips */}
                  <View style={styles.translateBox}>
                    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <Text style={styles.translateLabel}>Translate to</Text>
                      {(
                        [
                          { code: "mr", label: "मराठी" },
                          { code: "hi", label: "हिन्दी" },
                          { code: "en", label: "English" },
                        ] as const
                      ).map((c) => {
                        const active = translateTarget === c.code;
                        return (
                          <TouchableOpacity
                            key={c.code}
                            onPress={() => setTranslateTarget(active ? null : c.code)}
                            style={[styles.langChip, active && styles.langChipActive]}
                          >
                            <Text style={[styles.langChipText, active && { color: "#FFFFFF" }]}>
                              {c.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {translating ? (
                      <ActivityIndicator size="small" color="#5B33D6" style={{ alignSelf: "flex-start" }} />
                    ) : translateTarget && translatedPreview ? (
                      <Text style={styles.translatedPreviewText}>{translatedPreview}</Text>
                    ) : (
                      <Text style={styles.translateHint}>
                        The translation appears here. Check it before you save. Your original words
                        are always kept.
                      </Text>
                    )}
                  </View>
                </View>

                {/* Handover Note (ONLY here, not in Extras) */}
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Handover note</Text>
                  <View style={styles.lockPill}>
                    <Lock size={13} color="#92400E" />
                    <Text style={styles.lockPillText}>Only nurse and doctor can see this</Text>
                  </View>
                  <TextInput
                    value={handoverNote}
                    onChangeText={setHandoverNote}
                    multiline
                    placeholder="Optional note for the next nurse or the doctor..."
                    placeholderTextColor="#9CA3AF"
                    style={styles.notesInput}
                  />
                  <View style={styles.voiceRow}>
                    <TouchableOpacity
                      onPress={() =>
                        handoverVoice.listening
                          ? handoverVoice.stopListening()
                          : handoverVoice.startListening()
                      }
                      accessibilityLabel="Speak handover note"
                      style={[
                        styles.micBtn,
                        handoverVoice.listening && { backgroundColor: "#DC2626" },
                      ]}
                    >
                      <Mic size={20} color="#FFFFFF" />
                    </TouchableOpacity>
                    <Text style={[styles.voiceSub, { flex: 1 }]}>
                      {handoverVoice.listening
                        ? "Listening... tap to stop"
                        : "Tap to speak. It is written down in your language."}
                    </Text>
                  </View>
                </View>

                {/* Photos */}
                <View style={styles.card}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={styles.cardTitle}>Photos</Text>
                    <Text style={styles.cardSub}>{photos.length} of 3</Text>
                  </View>
                  {photos.length < 3 ? (
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <TouchableOpacity onPress={handleTakePhoto} style={styles.photoBtn}>
                        <Camera size={18} color="#4B27B8" />
                        <Text style={styles.photoBtnText}>Take photo</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={handlePickPhoto} style={styles.photoBtn}>
                        <ImageIcon size={18} color="#4B27B8" />
                        <Text style={styles.photoBtnText}>Gallery</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                  {photos.length > 0 ? (
                    <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
                      {photos.map((p, i) => (
                        <View key={p.uri + i} style={styles.photoThumbWrap}>
                          <Image source={{ uri: p.uri }} style={styles.photoThumb} />
                          <TouchableOpacity
                            onPress={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                            style={styles.photoDeleteBtn}
                          >
                            <Trash2 size={14} color="#FFFFFF" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>

                <TouchableOpacity onPress={handleNextStep} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>Continue to extras</Text>
                </TouchableOpacity>
              </>
            ) : null}

            {/* STEP 5: EXTRAS AND REVIEW */}
            {step === 5 ? (
              <>
                <View style={styles.card}>
                  <TouchableOpacity
                    onPress={() => setShowExtraTestModal(true)}
                    style={styles.dashedAddBtn}
                  >
                    <Plus size={18} color="#4B27B8" />
                    <Text style={styles.dashedAddText}>Add extra test</Text>
                  </TouchableOpacity>
                  <Text style={styles.extraSubText}>
                    Tests you did that are not in the care plan. Add the result and the price.
                  </Text>
                  {extraTests.map((t, i) => (
                    <View key={`et-${t.id || i}`} style={styles.extraListRow}>
                      <Text style={styles.extraRowName}>
                        {t.test_name}
                        {t.result_value ? ` · ${t.result_value} ${t.unit || ""}` : " · Awaiting result"}
                      </Text>
                      <Text style={styles.extraRowPrice}>₹{t.price || 0}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.card}>
                  <TouchableOpacity
                    onPress={() => setShowExtraItemModal(true)}
                    style={styles.dashedAddBtn}
                  >
                    <Plus size={18} color="#4B27B8" />
                    <Text style={styles.dashedAddText}>Add extra items used</Text>
                  </TouchableOpacity>
                  <Text style={styles.extraSubText}>
                    Items used during the visit with the price. The patient and family are told about
                    the extra cost.
                  </Text>
                  {extraItems.map((it, i) => (
                    <View key={`ei-${it.id || i}`} style={styles.extraListRow}>
                      <Text style={styles.extraRowName}>
                        {it.name} × {it.quantity}
                      </Text>
                      <Text style={styles.extraRowPrice}>₹{it.total || 0}</Text>
                    </View>
                  ))}
                </View>

                {/* Before you finish summary */}
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Before you finish</Text>
                  {[
                    ["Vitals entered", `${vitalsEnteredCount} of ${vitalsFields.length}`],
                    [
                      "Checkup questions answered",
                      `${checkupsAnsweredCount} of ${checkupFields.length}`,
                    ],
                    ["Visit notes", notes.trim() ? "Added" : "Not added"],
                    ["Photos", `${photos.length} of 3`],
                    ["Extra cost", `₹${totalExtraCost}`],
                  ].map(([k, v], i) => (
                    <View
                      key={k}
                      style={[
                        styles.summaryRow,
                        i > 0 && { borderTopWidth: 1, borderTopColor: "#EFEAF8" },
                      ]}
                    >
                      <Text style={styles.summaryKey}>{k}</Text>
                      <Text style={styles.summaryVal}>{v}</Text>
                    </View>
                  ))}

                  <View style={styles.yellowNotice}>
                    <Text style={styles.yellowNoticeText}>
                      Anything left empty will show "Not done" in the report. It is not hidden.
                    </Text>
                  </View>
                </View>

                {showExtraPayCard ? (
                  <View style={styles.payCard}>
                    <View style={styles.payHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>Extra Charges Payment (Razorpay)</Text>
                        <Text style={styles.extraSubText}>
                          Collect payment via UPI / QR / Card before completing this visit.
                        </Text>
                      </View>
                      <Text style={styles.payAmountBadge}>₹{effectivePayAmount}</Text>
                    </View>

                    {!extraPaySettled ? (
                      <View style={styles.payAmountInputRow}>
                        <Text style={styles.payAmountInputLabel}>Amount (₹)</Text>
                        <TextInput
                          value={extraPayInput}
                          onChangeText={(txt) => setExtraPayInput(txt.replace(/[^0-9]/g, ""))}
                          keyboardType="numeric"
                          placeholder="Enter ₹ amount"
                          placeholderTextColor="#9CA3AF"
                          style={styles.payAmountInput}
                        />
                        {totalExtraCost > 0 && extraPayInput !== String(totalExtraCost) ? (
                          <TouchableOpacity
                            onPress={() => setExtraPayInput(String(totalExtraCost))}
                            style={styles.useTotalChip}
                          >
                            <Text style={styles.useTotalChipText}>Total ₹{totalExtraCost}</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ) : null}

                    {extraPayError ? (
                      <View style={styles.errorBanner}>
                        <Text style={styles.errorBannerText}>{extraPayError}</Text>
                      </View>
                    ) : null}

                    {extraPaySettled ? (
                      <View style={styles.paySettledBox}>
                        <CheckCircle2 size={20} color="#14693A" />
                        <Text style={styles.paySettledText}>
                          Payment received & settled! You can now finish this visit.
                        </Text>
                      </View>
                    ) : extraPayLink ? (
                      <View style={styles.qrBox}>
                        <Image
                          source={{
                            uri: `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
                              extraPayLink.payment_url
                            )}`,
                          }}
                          style={styles.qrImage}
                        />
                        <Text style={styles.qrHintText}>
                          Show this QR to the patient (UPI / GPay / PhonePe / Paytm / Card).
                        </Text>
                        <TouchableOpacity
                          onPress={() => Linking.openURL(extraPayLink.payment_url)}
                          style={styles.payLinkBtn}
                        >
                          <ExternalLink size={16} color="#4B27B8" />
                          <Text style={styles.payLinkBtnText}>Open Razorpay Payment Page</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          disabled={extraPayChecking}
                          onPress={handleCheckExtraPayStatus}
                          style={styles.checkStatusBtn}
                        >
                          {extraPayChecking ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <RefreshCw size={16} color="#FFFFFF" />
                          )}
                          <Text style={styles.checkStatusBtnText}>Check Payment Status</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        disabled={extraPayBusy}
                        onPress={handleGenerateExtraPayLink}
                        style={[styles.generateQrBtn, extraPayBusy && { opacity: 0.65 }]}
                      >
                        {extraPayBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <QrCode size={18} color="#FFFFFF" />
                        )}
                        <Text style={styles.generateQrBtnText}>
                          Generate Razorpay QR / Pay Link
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}

                {isEditingNow ? (
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Reason for edit</Text>
                    <TextInput
                      value={editReason}
                      onChangeText={setEditReason}
                      placeholder="Briefly state why you are updating this report..."
                      placeholderTextColor="#9CA3AF"
                      style={styles.textFieldInput}
                    />
                  </View>
                ) : null}

                <TouchableOpacity
                  disabled={busy || paymentBlocked}
                  onPress={confirmSubmit}
                  style={[styles.primaryBtn, (busy || paymentBlocked) && { opacity: 0.55 }]}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {isEditingNow
                        ? "Save changes"
                        : paymentBlocked
                          ? "Complete Extra Payment First"
                          : "Review and finish"}
                    </Text>
                  )}
                </TouchableOpacity>
              </>
            ) : null}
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
        onSaved={(item) => {
          setExtraTests((prev) => [...prev, item]);
          setShowExtraTestModal(false);
        }}
      />

      <AddExtraItemModal
        visible={showExtraItemModal}
        token={token}
        visitId={visit.id}
        lang={lang}
        onClose={() => setShowExtraItemModal(false)}
        onSaved={(item) => {
          setExtraItems((prev) => [...prev, item]);
          setShowExtraItemModal(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F5F3FF" },
  templateBanner: {
    backgroundColor: "#EFEBFD",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  templateBannerLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#4B27B8",
    letterSpacing: 0.5,
  },
  templateBannerValue: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
    color: "#1E1540",
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#ECE8FA",
    padding: 16,
    gap: 10,
  },
  cardTitle: { fontSize: 17, fontWeight: "800", color: "#1E1540" },
  cardSub: { fontSize: 13, color: "#5B5478" },
  vitalBlock: { gap: 8 },
  vitalHeaderRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  vitalLabel: { fontSize: 15.5, fontWeight: "700", color: "#1E1540" },
  vitalUnit: { fontSize: 13, color: "#5B5478" },
  unitToggleWrap: { flexDirection: "row", gap: 4 },
  unitToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: "#F3F0FF",
  },
  unitToggleBtnActive: { backgroundColor: "#5B33D6" },
  unitToggleText: { fontSize: 12, fontWeight: "700", color: "#4B27B8" },
  skipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    backgroundColor: "#FFFFFF",
  },
  skipBtnActive: { backgroundColor: "#5B33D6", borderColor: "#5B33D6" },
  skipBtnText: { fontSize: 12.5, fontWeight: "700", color: "#4B27B8" },
  skippedHint: { fontSize: 12.5, color: "#5B5478", fontStyle: "italic" },
  reasonChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    backgroundColor: "#FAF9FD",
  },
  reasonChipActive: { backgroundColor: "#5B33D6", borderColor: "#5B33D6" },
  reasonChipText: { fontSize: 12, fontWeight: "600", color: "#4B27B8" },
  inputBoxRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E5DEFF",
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 48,
    backgroundColor: "#FFFFFF",
  },
  numberInput: { flex: 1, fontSize: 16, fontWeight: "600", color: "#1E1540", paddingVertical: 10 },
  rangeHintText: { fontSize: 12.5, color: "#7C7694", fontWeight: "600" },
  scaleGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  scaleCell: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  scaleCellActive: { backgroundColor: "#5B33D6", borderColor: "#5B33D6" },
  scaleCellText: { fontSize: 15, fontWeight: "700", color: "#1E1540" },
  scaleHint: { fontSize: 12, color: "#5B5478", marginTop: 6 },
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  normalChip: { backgroundColor: "#E6F6EC", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  normalChipText: { fontSize: 12, fontWeight: "700", color: "#14693A" },
  lastChip: { backgroundColor: "#EFEBFD", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  lastChipText: { fontSize: 12, fontWeight: "700", color: "#4B27B8" },
  statusChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  statusChipText: { fontSize: 12, fontWeight: "700" },
  unusualWarn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FEF3C7",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  unusualWarnText: { flex: 1, fontSize: 12.5, fontWeight: "700", color: "#92400E" },
  softNotice: { backgroundColor: "#EFEBFD", borderRadius: 16, padding: 14 },
  softNoticeText: { fontSize: 12.5, lineHeight: 18, color: "#3F3A60", fontWeight: "500" },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 18,
    backgroundColor: "#5B33D6",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  primaryBtnText: { fontSize: 16, fontWeight: "700", color: "#FFFFFF" },
  disclaimerText: { fontSize: 12, color: "#5B5478", textAlign: "center" },
  groupHeader: { fontSize: 12, fontWeight: "800", color: "#4B27B8", letterSpacing: 0.6 },
  questionText: { fontSize: 15, fontWeight: "700", color: "#1E1540", marginBottom: 8 },
  questionHint: { fontSize: 12.5, color: "#5B5478", marginBottom: 8 },
  answerBtnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  answerBtn: {
    flexGrow: 1,
    minWidth: 88,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  answerBtnActive: { backgroundColor: "#5B33D6", borderColor: "#5B33D6" },
  answerBtnText: { fontSize: 14, fontWeight: "700", color: "#1E1540" },
  textFieldInput: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    paddingHorizontal: 14,
    fontSize: 15,
    color: "#1E1540",
  },
  notesInput: {
    minHeight: 104,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    padding: 12,
    fontSize: 15,
    color: "#1E1540",
    textAlignVertical: "top",
  },
  voiceRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4 },
  micBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#5B33D6",
    alignItems: "center",
    justifyContent: "center",
  },
  voiceTitle: { fontSize: 14, fontWeight: "700", color: "#1E1540" },
  voiceSub: { fontSize: 12, color: "#5B5478", marginTop: 2 },
  permDeniedBox: {
    backgroundColor: "#FDE8E6",
    borderRadius: 12,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  permDeniedText: { flex: 1, fontSize: 12.5, fontWeight: "700", color: "#A31F18" },
  openSettingsBtn: { backgroundColor: "#FFFFFF", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  openSettingsText: { fontSize: 12, fontWeight: "700", color: "#A31F18" },
  voiceErrText: { fontSize: 12.5, color: "#A31F18" },
  translateBox: { backgroundColor: "#F7F5FF", borderRadius: 14, padding: 12, gap: 8 },
  translateLabel: { fontSize: 13, fontWeight: "700", color: "#4B27B8" },
  langChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5DEFF",
  },
  langChipActive: { backgroundColor: "#5B33D6", borderColor: "#5B33D6" },
  langChipText: { fontSize: 12.5, fontWeight: "700", color: "#1E1540" },
  translateHint: { fontSize: 12, color: "#5B5478", lineHeight: 17 },
  translatedPreviewText: { fontSize: 14, color: "#1E1540", fontWeight: "600", lineHeight: 20 },
  lockPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  lockPillText: { fontSize: 12, fontWeight: "700", color: "#92400E" },
  photoBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    backgroundColor: "#FAF9FD",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  photoBtnText: { fontSize: 14, fontWeight: "700", color: "#4B27B8" },
  photoThumbWrap: { position: "relative" },
  photoThumb: { width: 86, height: 86, borderRadius: 12 },
  photoDeleteBtn: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.65)",
    alignItems: "center",
    justifyContent: "center",
  },
  dashedAddBtn: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#C4B5FD",
    backgroundColor: "#FAF9FD",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  dashedAddText: { fontSize: 15, fontWeight: "700", color: "#4B27B8" },
  extraSubText: { fontSize: 12.5, color: "#5B5478", lineHeight: 17 },
  extraListRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#EFEAF8",
  },
  extraRowName: { flex: 1, fontSize: 14, fontWeight: "600", color: "#1E1540" },
  extraRowPrice: { fontSize: 14, fontWeight: "700", color: "#4B27B8" },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
  },
  summaryKey: { fontSize: 14, color: "#5B5478", fontWeight: "500" },
  summaryVal: { fontSize: 14, color: "#4B27B8", fontWeight: "700" },
  yellowNotice: { backgroundColor: "#FEF3C7", borderRadius: 12, padding: 12, marginTop: 4 },
  yellowNoticeText: { fontSize: 12.5, fontWeight: "600", color: "#92400E", lineHeight: 18 },
  errorBanner: { backgroundColor: "#FDE8E6", borderRadius: 14, padding: 12 },
  errorBannerText: { fontSize: 13.5, fontWeight: "700", color: "#A31F18" },
  doneCard: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
    gap: 12,
  },
  doneIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#E6F6EC",
    alignItems: "center",
    justifyContent: "center",
  },
  doneTitle: { fontSize: 20, fontWeight: "800", color: "#1E1540" },
  doneSub: { fontSize: 14, color: "#5B5478", textAlign: "center", lineHeight: 20 },
  payCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 16,
    gap: 12,
    borderWidth: 1.5,
    borderColor: "#DDD6FE",
  },
  payHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  payAmountBadge: {
    fontSize: 16,
    fontWeight: "800",
    color: "#4B27B8",
    backgroundColor: "#F3EFFE",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  paySettledBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#E6F6EC",
    borderRadius: 12,
    padding: 12,
  },
  paySettledText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "700",
    color: "#14693A",
  },
  qrBox: {
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  qrImage: {
    width: 210,
    height: 210,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    backgroundColor: "#FFFFFF",
  },
  qrHintText: {
    fontSize: 12.5,
    color: "#5B5478",
    textAlign: "center",
  },
  payLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#C4B5FD",
    backgroundColor: "#FAF9FD",
    width: "100%",
  },
  payLinkBtnText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#4B27B8",
  },
  checkStatusBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: "#14693A",
    width: "100%",
  },
  checkStatusBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  generateQrBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: "#4B27B8",
  },
  generateQrBtnText: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  payAmountInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  payAmountInputLabel: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#1E1540",
  },
  payAmountInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#DDD6FE",
    backgroundColor: "#FAF9FD",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: "700",
    color: "#1E1540",
  },
  useTotalChip: {
    backgroundColor: "#F3EFFE",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  useTotalChipText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#4B27B8",
  },
});
