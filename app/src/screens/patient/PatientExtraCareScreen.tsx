import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  ArrowLeft,
  BedDouble,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Mic,
  MicOff,
  MoreHorizontal,
  ShieldCheck,
  Stethoscope,
  Sun,
  UserCheck,
  X,
} from "lucide-react-native";
import {
  ActiveRefundPolicy,
  agreePatientCareRequest,
  cancelPatientCareRequest,
  careRequestReceiptUrl,
  CareRequestItem,
  CareRequestType,
  CheckinInputMethod,
  createPatientCareRequest,
  declinePatientCareRequest,
  deletePatientCareRequest,
  editPatientCareRequest,
  ExtraCareAvailability,
  ExtraCarePaymentInfo,
  ExtraCareQuote,
  ExtraCareRateCard,
  ExtraCareStaffType,
  fetchCareRequestPaymentStatus,
  fetchExtraCareAvailability,
  fetchExtraCareQuote,
  fetchExtraCareRateCards,
  fetchPatientCareRequests,
  fetchPatientProfile,
  fetchRefundPolicy,
  getLocalIsoDate,
  initiateCareRequestPayment,
  mockPayCareRequest,
  verifyCareRequestRazorpayPayment,
} from "../../api";
import { RazorpayCheckoutModal } from "../../components/RazorpayCheckoutModal";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { detectLanguageCode, useVoiceDictation } from "../../utils/voiceInput";

const CARE_TYPE_OPTIONS: Array<{
  key: CareRequestType;
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string }>;
}> = [
  { key: "CHECKUP_VISIT", label: "Checkup visit", Icon: Stethoscope },
  { key: "FEW_HOURS", label: "Stay a few hours", Icon: Clock },
  { key: "FULL_DAY", label: "Full day care", Icon: Sun },
  { key: "BED_CARE", label: "Bed care", Icon: BedDouble },
  { key: "OTHER", label: "Other", Icon: MoreHorizontal },
];

const START_TIME_OPTIONS = [
  "08:00 AM",
  "10:00 AM",
  "12:00 PM",
  "02:00 PM",
  "04:00 PM",
  "06:00 PM",
  "08:00 PM",
];

function isTimeAtLeast24HoursAhead(dateIso: string, timeStr: string): boolean {
  const parts = dateIso.split("-").map(Number);
  if (parts.length !== 3) return false;
  const m = timeStr.trim().toUpperCase().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (!m) return false;
  let hr = Number(m[1]);
  const mn = Number(m[2]);
  if (m[3] === "PM" && hr < 12) hr += 12;
  if (m[3] === "AM" && hr === 12) hr = 0;
  const target = new Date(parts[0], parts[1] - 1, parts[2], hr, mn, 0, 0);
  return target.getTime() >= Date.now() + 24 * 60 * 60 * 1000 - 60 * 1000;
}

const STAFF_DIFF_COPY: Record<
  AppLang,
  {
    nursingTitle: string;
    nonNursingTitle: string;
    canDo: string;
    cannotDo: string;
    nursingCan: string[];
    nursingCannot: string[];
    nonNursingCan: string[];
    nonNursingCannot: string[];
  }
> = {
  en: {
    nursingTitle: "Nursing staff",
    nonNursingTitle: "Non-nursing staff (Care Attendant)",
    canDo: "Can do",
    cannotDo: "Cannot do",
    nursingCan: ["Vitals check & monitoring", "Injections, IV & wound dressing", "Post-surgery & medical care"],
    nursingCannot: ["Prescribing new medicines", "Emergency hospital procedures"],
    nonNursingCan: ["Bathing, feeding & mobility help", "Companionship & bed positioning", "Reminder for scheduled medicines"],
    nonNursingCannot: ["Injections, IV or wound dressing", "Medical diagnosis or vitals reporting"],
  },
  mr: {
    nursingTitle: "नर्सिंग स्टाफ",
    nonNursingTitle: "नॉन-नर्सिंग स्टाफ (केअर अटेंडंट)",
    canDo: "काय करू शकतात",
    cannotDo: "काय करू शकत नाहीत",
    nursingCan: ["तपासणी व व्हायटल्स मोजणे", "इंजेक्शन, सलाईन व जखमेची ड्रेसिंग", "शस्त्रक्रियेनंतरची वैद्यकीय काळजी"],
    nursingCannot: ["नवीन औषधे लिहून देणे", "तातडीच्या हॉस्पिटल प्रक्रिया"],
    nonNursingCan: ["आंघोळ, जेवण व चालण्यास मदत", "सोबत व बेड पोझिशनिंग", "नियमित औषधांची आठवण"],
    nonNursingCannot: ["इंजेक्शन, सलाईन किंवा ड्रेसिंग", "वैद्यकीय निदान किंवा तपासणी अहवाल"],
  },
  hi: {
    nursingTitle: "नर्सिंग स्टाफ",
    nonNursingTitle: "नॉन-नर्सिंग स्टाफ (केयर अटेंडेंट)",
    canDo: "क्या कर सकते हैं",
    cannotDo: "क्या नहीं कर सकते",
    nursingCan: ["वाइटल्स जांच और निगरानी", "इंजेक्शन, ड्रिप और घाव की ड्रेसिंग", "सर्जरी के बाद की मेडिकल देखभाल"],
    nursingCannot: ["नई दवाइयां लिखना", "आपातकालीन अस्पताल प्रक्रियाएं"],
    nonNursingCan: ["नहलाना, खाना खिलाना और चलने में मदद", "देखरेख और बेड पोजिशनिंग", "नियमित दवाइयों की याद दिलाना"],
    nonNursingCannot: ["इंजेक्शन, ड्रिप या ड्रेसिंग", "मेडिकल निदान या वाइटल्स रिपोर्टिंग"],
  },
};

const HOURS_PER_DAY_OPTIONS = [4, 8, 12, 24] as const;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return getLocalIsoDate(d);
}

function addDaysToIso(baseIso: string, days: number): string {
  const parts = baseIso.split("-").map(Number);
  if (parts.length !== 3) return baseIso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + days);
  return getLocalIsoDate(d);
}

function parseHour24FromLabel(timeStr: string): number {
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 10;
  let hr = Number(m[1]);
  const ap = m[3].toUpperCase();
  if (ap === "PM" && hr < 12) hr += 12;
  if (ap === "AM" && hr === 12) hr = 0;
  return hr;
}

function isStartTimeValidForShift(
  unit: "hours" | "days" | "24h" | "night",
  timeStr: string
): { valid: boolean; hint: string } {
  const hr24 = parseHour24FromLabel(timeStr);
  if (unit === "night") {
    const ok = hr24 >= 18 || hr24 < 6;
    return { valid: ok, hint: "Night shift start time must be between 06:00 PM and 06:00 AM." };
  }
  if (unit === "hours" || unit === "days") {
    const ok = hr24 >= 9 && hr24 <= 20;
    return { valid: ok, hint: "Daytime start time must be between 09:00 AM and 08:00 PM." };
  }
  return { valid: true, hint: "24-Hour care can start at any time." };
}

function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "₹0";
  return `₹${amount.toLocaleString("en-IN")}`;
}

function getStatusBadge(status: string): { label: string; bg: string; text: string } {
  switch (status) {
    case "awaiting_payment":
      return { label: "Awaiting payment", bg: "#FEF3C7", text: "#92400E" };
    case "paid":
    case "matching":
      return { label: "Finding your staff…", bg: "#EDE7FF", text: "#3F1FA8" };
    case "unmatched":
      return { label: "Assigning coordinator", bg: "#FEF3C7", text: "#92400E" };
    case "refunded":
      return { label: "Refunded", bg: "#F1F5F9", text: "#475569" };
    case "price_offered":
      return { label: "Your reply needed", bg: "#FEF3C7", text: "#92400E" };
    case "patient_agreed":
      return { label: "Agreed · Assigning nurse", bg: "#EDE7FF", text: "#3F1FA8" };
    case "confirmed":
    case "ASSIGNED":
      return { label: "Confirmed", bg: "#E6F6EC", text: "#14693A" };
    case "patient_declined":
      return { label: "Declined", bg: "#FDE8E6", text: "#A31F18" };
    case "admin_declined":
    case "NOT_AVAILABLE":
      return { label: "Unavailable", bg: "#FDE8E6", text: "#A31F18" };
    case "cancelled":
    case "CANCELLED":
      return { label: "Cancelled", bg: "#F1F5F9", text: "#475569" };
    case "expired":
      return { label: "Expired", bg: "#F1F5F9", text: "#475569" };
    default:
      return { label: "Sent to us", bg: "#EDE7FF", text: "#4B27B8" };
  }
}

function getProgressStep(status: string): number {
  if (status === "confirmed" || status === "ASSIGNED") return 3;
  if (status === "price_offered" || status === "patient_agreed") return 2;
  return 1;
}

export default function PatientExtraCareScreen({
  token,
  patientName: _patientName,
  lang = "en",
  topInset,
  initialTab = "request",
  readOnly = false,
  onBack,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  topInset?: number;
  initialTab?: "request" | "requests";
  readOnly?: boolean;
  onBack: () => void;
}) {
  const tomorrowIso = addDaysIso(1);
  const in3DaysIso = addDaysIso(3);

  const [viewMode, setViewMode] = useState<"request" | "requests">(
    readOnly ? "requests" : initialTab
  );
  const [requests, setRequests] = useState<CareRequestItem[]>([]);
  const [availability, setAvailability] = useState<ExtraCareAvailability | null>(null);
  const [staffType, setStaffType] = useState<ExtraCareStaffType>("not_sure");
  const [careType, setCareType] = useState<CareRequestType>("CHECKUP_VISIT");
  const [genderPref, setGenderPref] = useState<"any" | "female" | "male">("any");
  const [startDate, setStartDate] = useState(tomorrowIso);
  const [startTime, setStartTime] = useState("10:00 AM");
  const [durationUnit, setDurationUnit] = useState<"hours" | "days" | "24h" | "night">("hours");
  const [durationValue, setDurationValue] = useState(2);
  const [hoursPerDay, setHoursPerDay] = useState<number>(8);
  const [note, setNote] = useState("");
  const [inputMethod, setInputMethod] = useState<CheckinInputMethod>("TYPED");
  const [originalLang, setOriginalLang] = useState<string>("en");
  const [contactName, setContactName] = useState(_patientName || "");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactAddress, setContactAddress] = useState("");

  const [quote, setQuote] = useState<ExtraCareQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [clockModalVisible, setClockModalVisible] = useState(false);
  const [clockHour, setClockHour] = useState(10);
  const [clockMinute, setClockMinute] = useState("00");
  const [clockAmPm, setClockAmPm] = useState<"AM" | "PM">("AM");
  const [refundPolicy, setRefundPolicy] = useState<ActiveRefundPolicy | null>(null);
  const [rateCards, setRateCards] = useState<{ nursing: ExtraCareRateCard | null; non_nursing: ExtraCareRateCard | null }>({
    nursing: null,
    non_nursing: null,
  });
  const [diffModalType, setDiffModalType] = useState<"nursing" | "non_nursing" | null>(null);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const noteInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const hourScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const minScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const [payModalReq, setPayModalReq] = useState<CareRequestItem | null>(null);
  const [paymentInfo, setPaymentInfo] = useState<ExtraCarePaymentInfo | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState("");
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [payNowTick, setPayNowTick] = useState(() => Date.now());

  const [pickerVisible, setPickerVisible] = useState(false);
  const tmrDate = new Date();
  tmrDate.setDate(tmrDate.getDate() + 1);
  const [calYear, setCalYear] = useState(tmrDate.getFullYear());
  const [calMonth, setCalMonth] = useState(tmrDate.getMonth());

  const [agreeModalItem, setAgreeModalItem] = useState<CareRequestItem | null>(null);
  const [editReqItem, setEditReqItem] = useState<CareRequestItem | null>(null);
  const [editReqNote, setEditReqNote] = useState("");
  const [editReqDuration, setEditReqDuration] = useState(1);
  const [editReqBusy, setEditReqBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [listError, setListError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [success, setSuccess] = useState("");
  const [headerSize, setHeaderSize] = useState({ width: 0, height: 0 });

  const handleVoiceTranscript = useCallback(
    (spoken: string, detectedLang: string) => {
      setInputMethod("VOICE");
      setOriginalLang(detectedLang || detectLanguageCode(spoken));
      setNote((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
    },
    []
  );

  const {
    listening,
    processing,
    permissionDenied,
    voiceError,
    startListening,
    stopListening,
    openSettings,
  } = useVoiceDictation({
    token,
    lang: "auto",
    onTranscript: handleVoiceTranscript,
  });

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setListError("");
      try {
        const [list, avail, pol, rcs, prof] = await Promise.all([
          fetchPatientCareRequests(token),
          fetchExtraCareAvailability(token).catch(() => null),
          fetchRefundPolicy(token, "extra_care").catch(() => null),
          fetchExtraCareRateCards(token).catch(() => null),
          fetchPatientProfile(token).catch(() => null),
        ]);
        if (pol) setRefundPolicy(pol);
        if (rcs) setRateCards(rcs);
        if (prof) {
          setContactName((prev) => prev.trim() || prof.full_name || _patientName || "");
          setContactPhone((prev) => prev.trim() || prof.phone || prof.emergency_contact_phone || "");
          setContactEmail((prev) => prev.trim() || prof.email || "");
          const addrObj = prof.address;
          const addrStr = addrObj
            ? [addrObj.line, addrObj.city, addrObj.state, addrObj.pincode]
                .map((s) => (s || "").trim())
                .filter(Boolean)
                .join(", ")
            : "";
          setContactAddress((prev) => prev.trim() || addrStr);
        }
        setRequests(Array.isArray(list) ? list : []);
        if (avail) {
          setAvailability(avail);
          setStaffType((prev) => {
            if (prev === "nursing" && !avail.nursing_available) return "not_sure";
            if (prev === "non_nursing" && !avail.non_nursing_available) return "not_sure";
            return prev;
          });
        }
      } catch (e: unknown) {
        console.warn("[ExtraCare] Failed to load requests:", e);
        setListError("We could not load your requests right now. Please try again in a moment.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  // Ensure startTime is at least 24h from now when startDate changes
  useEffect(() => {
    if (!isTimeAtLeast24HoursAhead(startDate, startTime)) {
      const firstValid = START_TIME_OPTIONS.find((t) => isTimeAtLeast24HoursAhead(startDate, t));
      if (firstValid) setStartTime(firstValid);
    }
  }, [startDate, startTime]);

  // Live price quote whenever fixed-rate staffType & schedule change
  useEffect(() => {
    if (staffType === "not_sure") {
      setQuote(null);
      setQuoteError("");
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    setQuoteError("");
    fetchExtraCareQuote(token, {
      staff_type: staffType,
      care_type: careType,
      start_date: startDate,
      start_time: startTime,
      duration_value: durationValue,
      duration_unit: durationUnit,
      hours_per_day: durationUnit === "days" ? hoursPerDay : null,
    })
      .then((q) => {
        if (!cancelled) setQuote(q);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(e instanceof Error ? e.message : "Could not calculate quote.");
        }
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, staffType, careType, startDate, startTime, durationValue, durationUnit, hoursPerDay]);

  const cleanNote = note.trim();
  const isDateValid = startDate >= tomorrowIso && isTimeAtLeast24HoursAhead(startDate, startTime);
  const isFixedRate = staffType === "nursing" || staffType === "non_nursing";
  const isContactValid =
    contactName.trim().length >= 2 &&
    contactPhone.replace(/\D/g, "").length >= 10 &&
    contactEmail.trim().includes("@") &&
    contactAddress.trim().length >= 4;
  const isFormValid =
    Boolean(careType) &&
    isDateValid &&
    durationValue >= 1 &&
    cleanNote.length >= 10 &&
    isContactValid;

  async function openPayForRequest(req: CareRequestItem) {
    setPayModalReq(req);
    setPayError("");
    setCheckoutVisible(false);
    setPayBusy(true);
    try {
      const info = await initiateCareRequestPayment(token, req.id);
      setPaymentInfo(info);
    } catch (e: unknown) {
      setPayError(e instanceof Error ? e.message : "Could not start payment.");
    } finally {
      setPayBusy(false);
    }
  }

  useEffect(() => {
    if (!payModalReq || paymentInfo?.status !== "pending") return;
    const pollId = setInterval(() => {
      fetchCareRequestPaymentStatus(token, payModalReq.id)
        .then((info) => {
          setPaymentInfo(info);
          if (info.status === "paid") {
            load(true).catch(() => {});
          }
        })
        .catch(() => {});
    }, 3000);
    const tickId = setInterval(() => setPayNowTick(Date.now()), 1000);
    return () => {
      clearInterval(pollId);
      clearInterval(tickId);
    };
  }, [payModalReq, paymentInfo?.status, token]);

  async function refreshPaymentStatus() {
    if (!payModalReq) return;
    setPayBusy(true);
    setPayError("");
    try {
      const info = await fetchCareRequestPaymentStatus(token, payModalReq.id);
      setPaymentInfo(info);
      if (info.status === "paid") {
        await load(true);
      }
    } catch (e: unknown) {
      setPayError(e instanceof Error ? e.message : "Could not check payment status.");
    } finally {
      setPayBusy(false);
    }
  }

  async function handleMockPay(outcome: "paid" | "failed") {
    if (!payModalReq || payBusy) return;
    setPayBusy(true);
    setPayError("");
    try {
      const info = await mockPayCareRequest(token, payModalReq.id, outcome);
      setPaymentInfo(info);
      await load(true);
    } catch (e: unknown) {
      setPayError(e instanceof Error ? e.message : "Payment simulation failed.");
    } finally {
      setPayBusy(false);
    }
  }

  async function handleSubmit() {
    if (submitting) return;
    if (!isContactValid) {
      setSubmitError("Please fill in your full name, valid 10-digit phone number, email address, and full location/address.");
      return;
    }
    if (!isFormValid) {
      setSubmitError("Please complete all required care details (minimum 10 characters in care notes).");
      return;
    }
    if (!isDateValid) {
      setSubmitError("Start date and time must be at least 24 hours from now.");
      return;
    }
    const payNow = isFixedRate && !!quote;
    if (payNow && !termsAccepted) {
      setSubmitError("Please accept the cancellation & refund policy before paying.");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    setSuccess("");
    try {
      const detected = inputMethod === "VOICE" ? originalLang : detectLanguageCode(cleanNote);
      const created = await createPatientCareRequest(token, {
        care_type: durationUnit === "night" ? "NIGHT_SHIFT" : careType,
        staff_type: staffType,
        gender_preference: careType === "CHECKUP_VISIT" ? "" : genderPref,
        start_date: startDate,
        start_time: startTime,
        duration_value: durationValue,
        duration_unit: durationUnit,
        hours_per_day: durationUnit === "days" ? hoursPerDay : null,
        note: cleanNote,
        original_text: cleanNote,
        original_lang: detected,
        input_method: inputMethod,
        terms_accepted: payNow,
        request_only: !payNow,
        patient_name: contactName.trim(),
        patient_phone: contactPhone.trim(),
        patient_email: contactEmail.trim(),
        patient_address: contactAddress.trim(),
      });
      setRequests((prev) => [created, ...prev]);
      setNote("");
      setInputMethod("TYPED");
      setTermsAccepted(false);
      if (payNow) {
        setViewMode("requests");
        await openPayForRequest(created);
      } else {
        setSuccess("Request sent. VivoQuest will message you on WhatsApp with the rate and payment details.");
        setViewMode("requests");
      }
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to submit request:", e);
      setSubmitError(e instanceof Error ? e.message : "We could not send your request right now.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmAgree() {
    if (!agreeModalItem || busyId !== null) return;
    const item = agreeModalItem;
    setAgreeModalItem(null);
    setBusyId(item.id);
    setListError("");
    try {
      const updated = await agreePatientCareRequest(token, item.id);
      setRequests((prev) => prev.map((r) => (r.id === item.id ? updated : r)));
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to agree:", e);
      setListError("We could not confirm your reply right now. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDecline(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    setListError("");
    try {
      const updated = await declinePatientCareRequest(token, id);
      setRequests((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to decline:", e);
      setListError("We could not update your request right now. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveEditRequest() {
    if (!editReqItem || editReqBusy) return;
    if (editReqNote.trim().length < 10) {
      Alert.alert("Note too short", "Please enter at least 10 characters describing the care needed.");
      return;
    }
    setEditReqBusy(true);
    try {
      const updated = await editPatientCareRequest(token, editReqItem.id, {
        duration_value: editReqDuration,
        note: editReqNote.trim(),
      });
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditReqItem(null);
      setSuccess("Request updated.");
    } catch (e: unknown) {
      Alert.alert("Could not update", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setEditReqBusy(false);
    }
  }

  function confirmDeleteRequest(r: CareRequestItem) {
    Alert.alert(
      "Delete Request?",
      "Are you sure you want to permanently delete this extra care request?",
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setBusyId(r.id);
            try {
              await deletePatientCareRequest(token, r.id);
              setRequests((prev) => prev.filter((item) => item.id !== r.id));
            } catch (e: unknown) {
              Alert.alert("Could not delete", e instanceof Error ? e.message : "Please try again.");
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  }

  function confirmCancelWithPolicy(r: CareRequestItem) {
    const isPaid = r.payment_status === "paid" || ["paid", "matching", "assigned", "confirmed"].includes(r.status);
    const is24hPlus = isTimeAtLeast24HoursAhead(r.start_date, r.start_time || "09:00 AM");
    const msg = isPaid
      ? is24hPlus
        ? "Cancelling 24+ hours before start: you will receive a 100% refund."
        : "Cancelling within 24 hours of start (staff/process already assigned): a 20% cancellation fee applies and 80% will be refunded."
      : "Are you sure you want to cancel this request?";
    Alert.alert("Cancel Extra Care Request?", msg, [
      { text: "Keep", style: "cancel" },
      {
        text: isPaid ? (is24hPlus ? "Cancel (100% Refund)" : "Cancel (80% Refund)") : "Yes, Cancel",
        style: "destructive",
        onPress: () => handleCancel(r.id),
      },
    ]);
  }

  async function handleCancel(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    setListError("");
    try {
      const updated = await cancelPatientCareRequest(token, id);
      setRequests((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to cancel:", e);
      setListError("We could not cancel your request right now. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  function renderCalendarGrid() {
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);

    const rows: Array<Array<number | null>> = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));

    return (
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <TouchableOpacity
            accessibilityLabel="Previous month"
            onPress={() => {
              if (calMonth === 0) {
                setCalYear((y) => y - 1);
                setCalMonth(11);
              } else setCalMonth((m) => m - 1);
            }}
            style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          >
            <ChevronLeft size={20} color={theme.colors.textPrimary} />
          </TouchableOpacity>
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
            {MONTHS[calMonth]} {calYear}
          </Text>
          <TouchableOpacity
            accessibilityLabel="Next month"
            onPress={() => {
              if (calMonth === 11) {
                setCalYear((y) => y + 1);
                setCalMonth(0);
              } else setCalMonth((m) => m + 1);
            }}
            style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          >
            <ChevronRight size={20} color={theme.colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: "row" }}>
          {WEEKDAYS.map((w) => (
            <Text
              key={w}
              style={{ flex: 1, textAlign: "center", fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary }}
            >
              {w}
            </Text>
          ))}
        </View>
        {rows.map((row, rIdx) => (
          <View key={rIdx} style={{ flexDirection: "row", gap: 4 }}>
            {row.map((day, cIdx) => {
              if (!day) return <View key={cIdx} style={{ flex: 1, height: 40 }} />;
              const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const disabled = iso < tomorrowIso;
              const selected = iso === startDate;
              return (
                <TouchableOpacity
                  key={cIdx}
                  disabled={disabled}
                  onPress={() => {
                    setStartDate(iso);
                    setPickerVisible(false);
                  }}
                  style={{
                    flex: 1,
                    height: 40,
                    borderRadius: 10,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: selected ? theme.colors.primary : "transparent",
                    opacity: disabled ? 0.3 : 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: selected ? "700" : "500",
                      color: selected ? "#FFFFFF" : theme.colors.textPrimary,
                    }}
                  >
                    {day}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>
    );
  }

  const priceReadyCount = requests.filter((r) => r.status === "price_offered").length;

  return (
    <View style={{ flex: 1, backgroundColor: "#F4F1FF" }}>
      <PatientAppHeader
        title={viewMode === "requests" ? "Your requests" : "Need Extra Care"}
        lang={lang}
        topInset={topInset}
        onBack={onBack}
        rightAction={
          !readOnly ? (
            <View
              style={{
                flexDirection: "row",
                backgroundColor: "rgba(255,255,255,0.18)",
                borderRadius: 999,
                padding: 3,
              }}
            >
              <TouchableOpacity
                onPress={() => setViewMode("request")}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 999,
                  backgroundColor: viewMode === "request" ? "#FFFFFF" : "transparent",
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "700",
                    color: viewMode === "request" ? "#3F1FA8" : "#FFFFFF",
                  }}
                >
                  Request
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setViewMode("requests")}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 999,
                  backgroundColor: viewMode === "requests" ? "#FFFFFF" : "transparent",
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "700",
                    color: viewMode === "requests" ? "#3F1FA8" : "#FFFFFF",
                  }}
                >
                  Your requests ({requests.length})
                </Text>
              </TouchableOpacity>
            </View>
          ) : null
        }
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {/* Purple Gradient Hero Banner */}
        <View
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width !== headerSize.width || height !== headerSize.height) {
              setHeaderSize({ width, height });
            }
          }}
          style={{
            paddingTop: 8,
            paddingBottom: 22,
            paddingHorizontal: 16,
            borderBottomLeftRadius: 28,
            borderBottomRightRadius: 28,
            overflow: "hidden",
            backgroundColor: "#4B27B8",
            gap: 14,
          }}
        >
          {headerSize.width > 0 && headerSize.height > 0 ? (
            <Svg
              width={headerSize.width}
              height={headerSize.height}
              style={{ position: "absolute", top: 0, left: 0 }}
            >
              <Defs>
                <LinearGradient id="extraCareGrad" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#3F1FA8" />
                  <Stop offset="1" stopColor="#6D42E8" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width={headerSize.width} height={headerSize.height} fill="url(#extraCareGrad)" />
            </Svg>
          ) : null}

          {viewMode === "request" ? (
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 20,
                padding: 16,
                gap: 12,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 14, fontWeight: "700", color: "#3F1FA8" }}>
                  Need a nurse or care provider beyond your scheduled visits?
                </Text>
                <TouchableOpacity
                  accessibilityLabel="How Extra Care works"
                  onPress={() => setHowItWorksOpen(true)}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    backgroundColor: "#EDE7FF",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Info size={17} color="#5B33D6" />
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                {[
                  { n: "1", label: "Pick staff & shift" },
                  { n: "2", label: "See live total" },
                  { n: "3", label: "Pay & confirm" },
                ].map((step) => (
                  <View key={step.n} style={{ flex: 1, alignItems: "center", gap: 6 }}>
                    <View
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        backgroundColor: "#5B33D6",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>{step.n}</Text>
                    </View>
                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: "#1E1540", textAlign: "center" }}>
                      {step.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 20,
                padding: 14,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 14,
                  backgroundColor: "#5B33D6",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Stethoscope size={20} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "800", color: "#1E1540" }}>
                  {priceReadyCount > 0
                    ? `${priceReadyCount} ${priceReadyCount === 1 ? "request needs" : "requests need"} your reply`
                    : "Track your extra care requests"}
                </Text>
                <Text style={{ fontSize: 12.5, color: "#5B5478", marginTop: 2 }}>
                  {priceReadyCount > 0
                    ? "Check the price and tap Agree or Decline."
                    : "You will be notified as soon as your price is ready."}
                </Text>
              </View>
            </View>
          )}
        </View>

        <View style={{ padding: 16, gap: 14 }}>
          {viewMode === "requests" && listError ? (
            <ErrorState message={listError} onRetry={() => load(false)} />
          ) : null}
          {viewMode === "request" && submitError ? (
            <ErrorState message={submitError} onRetry={handleSubmit} />
          ) : null}
          {success ? (
            <View
              style={{
                backgroundColor: "#E6F6EC",
                borderRadius: 14,
                padding: 12,
                borderWidth: 1,
                borderColor: "#A7DFBE",
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#14693A" }}>{success}</Text>
            </View>
          ) : null}

          {viewMode === "request" && !readOnly ? (
            <>
              {/* 0. Who do you need? */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 10 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  Who do you need? <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>

                {(
                  [
                    {
                      key: "nursing" as const,
                      title: STAFF_DIFF_COPY[lang]?.nursingTitle || "Nursing staff",
                      subtitle: "Vitals, injections, IV, post-op & medical care",
                      available: availability ? availability.nursing_available : true,
                      hasDiff: true,
                    },
                    {
                      key: "non_nursing" as const,
                      title: STAFF_DIFF_COPY[lang]?.nonNursingTitle || "Non-nursing staff (Care Attendant)",
                      subtitle: "Bathing, feeding, mobility, companionship & daily help",
                      available: availability ? availability.non_nursing_available : true,
                      hasDiff: true,
                    },
                  ] as const
                ).map((opt) => {
                  const active = staffType === opt.key;
                  const disabled = !opt.available;
                  return (
                    <View
                      key={opt.key}
                      style={{
                        borderRadius: 14,
                        borderWidth: active ? 1.8 : 1,
                        borderColor: active ? "#5B33D6" : "#E5E7EB",
                        backgroundColor: active ? "#F8F6FF" : "#FFFFFF",
                        padding: 12,
                        opacity: disabled ? 0.55 : 1,
                        gap: 6,
                      }}
                    >
                      <TouchableOpacity
                        disabled={disabled}
                        onPress={() => {
                          setStaffType(opt.key);
                          if (opt.key === "non_nursing" && careType === "CHECKUP_VISIT") {
                            setCareType("FEW_HOURS");
                          }
                        }}
                        style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
                      >
                        <View
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            backgroundColor: active ? "#5B33D6" : "#EDE7FF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <UserCheck size={18} color={active ? "#FFFFFF" : "#5B33D6"} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#1E1540" }}>
                            {opt.title}
                          </Text>
                          <Text style={{ fontSize: 12, color: "#5B5478", marginTop: 1 }}>
                            {disabled ? "Not available right now" : opt.subtitle}
                          </Text>
                        </View>
                      </TouchableOpacity>
                      {opt.hasDiff ? (
                        <TouchableOpacity
                          onPress={() => setDiffModalType(opt.key as "nursing" | "non_nursing")}
                          style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" }}
                        >
                          <Info size={13} color="#5B33D6" />
                          <Text style={{ fontSize: 12, fontWeight: "700", color: "#5B33D6" }}>
                            What is the difference?
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {/* 1. Type of care (adapts to staff_type) */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  What kind of care do you need? <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                  {CARE_TYPE_OPTIONS.filter((opt) =>
                    staffType === "non_nursing" ? opt.key !== "CHECKUP_VISIT" : true
                  ).map((opt) => {
                    const active = careType === opt.key;
                    const IconComp = opt.Icon;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        accessibilityLabel={opt.label}
                        onPress={() => setCareType(opt.key)}
                        style={{
                          width: "48%",
                          minHeight: 62,
                          borderRadius: 14,
                          borderWidth: active ? 1.8 : 1,
                          borderColor: active ? "#5B33D6" : "#E5E7EB",
                          backgroundColor: active ? "#F8F6FF" : "#FFFFFF",
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <View
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            backgroundColor: active ? "#5B33D6" : "#EDE7FF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <IconComp size={18} color={active ? "#FFFFFF" : "#5B33D6"} />
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540", flex: 1 }}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* 2. For how long? (picked BEFORE Start date & time so time window matches shift) */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 14 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  For how long? <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>

                <View style={{ flexDirection: "row", backgroundColor: "#EDE7FF", borderRadius: 12, padding: 4 }}>
                  {(
                    [
                      { unit: "hours", label: "Hours" },
                      { unit: "days", label: "Full Day" },
                      { unit: "24h", label: "24-Hour" },
                      { unit: "night", label: "Night" },
                    ] as const
                  ).map((opt) => {
                    const active = durationUnit === opt.unit;
                    return (
                      <TouchableOpacity
                        key={opt.unit}
                        onPress={() => {
                          setDurationUnit(opt.unit);
                          setDurationValue((v) => Math.max(1, v));
                          if (opt.unit === "night") {
                            if (!isStartTimeValidForShift("night", startTime).valid) {
                              setStartTime("08:00 PM");
                            }
                          } else if (!isStartTimeValidForShift(opt.unit, startTime).valid) {
                            setStartTime("09:00 AM");
                          }
                        }}
                        style={{
                          flex: 1,
                          paddingVertical: 9,
                          borderRadius: 9,
                          backgroundColor: active ? "#FFFFFF" : "transparent",
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: "700", color: active ? "#3F1FA8" : "#5B5478" }}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 20 }}>
                  <TouchableOpacity
                    accessibilityLabel="Decrease duration"
                    onPress={() => setDurationValue((v) => Math.max(1, v - 1))}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      backgroundColor: "#EDE7FF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 22, fontWeight: "700", color: "#3F1FA8" }}>−</Text>
                  </TouchableOpacity>

                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, minWidth: 90, justifyContent: "center" }}>
                    <Text style={{ fontSize: 28, fontWeight: "800", color: "#3F1FA8" }}>{durationValue}</Text>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#5B5478" }}>
                      {durationUnit === "hours"
                        ? durationValue === 1
                          ? "hour"
                          : "hours"
                        : durationUnit === "night"
                          ? durationValue === 1
                            ? "night"
                            : "nights"
                          : durationUnit === "24h"
                            ? durationValue === 1
                              ? "day (24h)"
                              : "days (24h)"
                            : durationValue === 1
                              ? "full day (8 hrs)"
                              : "full days (8 hrs each)"}
                    </Text>
                  </View>

                  <TouchableOpacity
                    accessibilityLabel="Increase duration"
                    onPress={() => setDurationValue((v) => Math.min(30, v + 1))}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      backgroundColor: "#EDE7FF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 22, fontWeight: "700", color: "#3F1FA8" }}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* 3. Start date & time */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  Start date <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => setStartDate(tomorrowIso)}
                    style={{
                      flex: 1,
                      minHeight: 42,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: startDate === tomorrowIso ? "#5B33D6" : "#E5E7EB",
                      backgroundColor: startDate === tomorrowIso ? "#5B33D6" : "#FFFFFF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: startDate === tomorrowIso ? "#FFFFFF" : "#1E1540" }}>
                      Tomorrow
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setPickerVisible(true)}
                    style={{
                      flex: 1.1,
                      minHeight: 42,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: startDate !== tomorrowIso ? "#5B33D6" : "#E5E7EB",
                      backgroundColor: startDate !== tomorrowIso ? "#5B33D6" : "#FFFFFF",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    <Calendar
                      size={15}
                      color={startDate !== tomorrowIso ? "#FFFFFF" : "#1E1540"}
                    />
                    <Text
                      style={{
                        fontSize: 13.5,
                        fontWeight: "700",
                        color: startDate !== tomorrowIso ? "#FFFFFF" : "#1E1540",
                      }}
                    >
                      Pick a date
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={{ backgroundColor: "#EDE7FF", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#3F1FA8" }}>
                    Selected: {formatFriendlyDate(startDate, lang)} ({startDate})
                  </Text>
                </View>

                <Text style={{ fontSize: 12.5, color: "#5B5478" }}>
                  Requests need at least 24 hours&apos; notice. Care cannot start today.
                </Text>

                <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540", marginTop: 4 }}>
                  Start time <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>
                <Text style={{ fontSize: 12, color: "#5B5478" }}>
                  {durationUnit === "night"
                    ? "Night shift window: 06:00 PM – 06:00 AM"
                    : durationUnit === "24h"
                      ? "24-Hour care: any start time"
                      : "Daytime window: 09:00 AM – 08:00 PM"}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    const m = startTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
                    if (m) {
                      const h = Number(m[1]);
                      const mn = m[2];
                      setClockHour(h);
                      setClockMinute(mn);
                      setClockAmPm(m[3].toUpperCase() === "PM" ? "PM" : "AM");
                      setTimeout(() => {
                        hourScrollRef.current?.scrollTo({ y: Math.max(0, h - 1) * 44, animated: false });
                        const mIdx = Math.floor(Number(mn) / 5);
                        minScrollRef.current?.scrollTo({ y: Math.max(0, mIdx) * 44, animated: false });
                      }, 60);
                    }
                    setClockModalVisible(true);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    borderRadius: 14,
                    borderWidth: 1.5,
                    borderColor: "#5B33D6",
                    backgroundColor: "#F5F2FC",
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Clock size={20} color="#5B33D6" />
                    <View>
                      <Text style={{ fontSize: 15, fontWeight: "800", color: "#1E1540" }}>{startTime}</Text>
                      <Text style={{ fontSize: 11.5, color: "#5B5478" }}>Tap clock to choose start time</Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: "#5B33D6" }}>Change</Text>
                </TouchableOpacity>
              </View>

              {/* Gender Preference (hidden for Checkup visit) */}
              {careType !== "CHECKUP_VISIT" ? (
                <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 10 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                    Staff gender preference
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(
                      [
                        { key: "any", label: "No preference" },
                        { key: "female", label: "Female" },
                        { key: "male", label: "Male" },
                      ] as const
                    ).map((g) => {
                      const active = genderPref === g.key;
                      return (
                        <TouchableOpacity
                          key={g.key}
                          onPress={() => setGenderPref(g.key)}
                          style={{
                            flex: 1,
                            minHeight: 42,
                            borderRadius: 12,
                            borderWidth: active ? 1.6 : 1,
                            borderColor: active ? "#5B33D6" : "#E5E7EB",
                            backgroundColor: active ? "#F8F6FF" : "#FFFFFF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 13, fontWeight: "700", color: active ? "#3F1FA8" : "#1E1540" }}>
                            {g.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* 4. What help is needed */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  What help is needed? <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>

                <TextInput
                  ref={noteInputRef}
                  accessibilityLabel="What help is needed"
                  value={note}
                  onChangeText={(txt) => {
                    setNote(txt);
                    if (inputMethod !== "VOICE") {
                      setInputMethod("TYPED");
                      setOriginalLang(detectLanguageCode(txt));
                    }
                  }}
                  placeholder="Tell us exactly what help is needed, for example: patient is on bed rest, nobody is at home, needs help with food, medicines and washing."
                  placeholderTextColor="#9CA3AF"
                  multiline
                  style={{
                    minHeight: 112,
                    borderWidth: 1,
                    borderColor: "#E5E7EB",
                    borderRadius: 14,
                    padding: 12,
                    fontSize: 15,
                    color: "#1E1540",
                    textAlignVertical: "top",
                    backgroundColor: "#FAFAFC",
                  }}
                />

                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <TouchableOpacity
                    accessibilityLabel="Speak instead of typing"
                    onPress={() => {
                      if (listening) {
                        stopListening();
                      } else {
                        noteInputRef.current?.focus();
                        startListening();
                      }
                    }}
                    disabled={processing}
                    style={{
                      width: 50,
                      height: 50,
                      borderRadius: 25,
                      backgroundColor: listening ? "#B3261E" : "#5B33D6",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {processing ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : listening ? (
                      <MicOff size={22} color="#FFFFFF" />
                    ) : (
                      <Mic size={22} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>
                  <Text style={{ flex: 1, fontSize: 12.5, color: "#5B5478", lineHeight: 17 }}>
                    {listening
                      ? "Listening... tap to stop"
                      : processing
                        ? "Writing it down..."
                        : "Tap and speak in any language. We write down what you say. Your words are shared with your care team."}
                  </Text>
                </View>

                {voiceError ? (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 12.5, color: "#B3261E", fontWeight: "600" }}>{voiceError}</Text>
                    {permissionDenied ? (
                      <TouchableOpacity
                        onPress={openSettings}
                        style={{
                          alignSelf: "flex-start",
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: "#F5C2C7",
                          backgroundColor: "#FFF4F3",
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#B3261E" }}>Open settings</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
                {cleanNote.length > 0 && cleanNote.length < 10 ? (
                  <Text style={{ fontSize: 12, color: "#B3261E" }}>
                    Please write at least 10 characters ({10 - cleanNote.length} more).
                  </Text>
                ) : null}
              </View>

              {isFixedRate && (staffType === "nursing" ? rateCards.nursing : rateCards.non_nursing) ? (() => {
                const rc = (staffType === "nursing" ? rateCards.nursing : rateCards.non_nursing)!;
                const hourlyInr = Math.round(rc.day_hourly_rate_paise / 100);
                const fullDayInr = rc.full_day_rate_paise
                  ? Math.round(rc.full_day_rate_paise / 100)
                  : Math.round((rc.day_hourly_rate_paise * 12) / 100);
                const h24Inr = rc.flat_24h_rate_paise
                  ? Math.round(rc.flat_24h_rate_paise / 100)
                  : Math.round((rc.day_hourly_rate_paise * 12 + rc.night_hourly_rate_paise * 12) / 100);
                const nightInr = rc.night_shift_rate_paise
                  ? Math.round(rc.night_shift_rate_paise / 100)
                  : Math.round((rc.night_hourly_rate_paise * 8) / 100);
                return (
                  <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 10 }}>
                    <Text style={{ fontSize: 14, fontWeight: "800", color: "#1E1540" }}>
                      {staffType === "nursing" ? "Nursing" : "Non-Nursing"} Rate Card
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {[
                        { label: "Hourly", val: `₹${hourlyInr}/hr`, active: durationUnit === "hours" },
                        { label: "Full Day", val: `₹${fullDayInr}`, active: durationUnit === "days" },
                        { label: "24-Hour", val: `₹${h24Inr}`, active: durationUnit === "24h" },
                        { label: "Night Shift", val: `₹${nightInr}`, active: durationUnit === "night" },
                      ].map((c) => (
                        <View
                          key={c.label}
                          style={{
                            flexBasis: "48%",
                            flexGrow: 1,
                            borderRadius: 12,
                            borderWidth: 1.5,
                            borderColor: c.active ? "#5B33D6" : "#E8E3F7",
                            backgroundColor: c.active ? "#F5F2FC" : "#FAF9FE",
                            padding: 10,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#5B5478" }}>{c.label}</Text>
                          <Text style={{ fontSize: 16, fontWeight: "800", color: "#3F1FA8", marginTop: 2 }}>{c.val}</Text>
                        </View>
                      ))}
                    </View>
                    {rc.note ? (
                      <Text style={{ fontSize: 12, fontWeight: "600", color: "#5B5478", marginTop: 2 }}>
                        Note: {rc.note}
                      </Text>
                    ) : null}
                  </View>
                );
              })() : null}

              {isFixedRate && quote ? (
                <View
                  style={{
                    backgroundColor: "#F5F2FC",
                    borderRadius: 16,
                    borderWidth: 1.5,
                    borderColor: "#5B33D6",
                    padding: 14,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 14, fontWeight: "800", color: "#1E1540" }}>
                      Total Care Fee ({quote.total_hours} hrs)
                    </Text>
                    <Text style={{ fontSize: 22, fontWeight: "800", color: "#3F1FA8" }}>
                      {formatInr(quote.total_paise / 100)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setTermsAccepted((v) => !v)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 4 }}
                  >
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 6,
                        borderWidth: 1.5,
                        borderColor: "#5B33D6",
                        backgroundColor: termsAccepted ? "#5B33D6" : "#FFFFFF",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {termsAccepted ? <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "800" }}>✓</Text> : null}
                    </View>
                    <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "600", color: "#1E1540" }}>
                      I accept the cancellation &amp; refund policy and want to pay via Razorpay.
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View
                  style={{
                    backgroundColor: "#F3EFFE",
                    borderRadius: 16,
                    padding: 14,
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: "600", color: "#3A1A9C", lineHeight: 19 }}>
                    After you send this request, VivoQuest will message you on WhatsApp with the rate and
                    payment scanner. Once payment is confirmed, we will assign your care provider.
                  </Text>
                </View>
              )}

              {(refundPolicy?.enabled !== false && (quote?.terms_text || (refundPolicy && refundPolicy.tiers.length > 0))) ? (
                <View
                  style={{
                    backgroundColor: "#FFFBEB",
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: "#FDE68A",
                    padding: 13,
                    gap: 6,
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#92400E" }}>
                    CANCELLATION & REFUND POLICY {refundPolicy ? `(v${refundPolicy.version})` : ""}
                  </Text>
                  {refundPolicy && refundPolicy.tiers.length > 0 ? (
                    refundPolicy.tiers.map((t) => (
                      <Text key={t.id} style={{ fontSize: 12.5, color: "#78350F", lineHeight: 18 }}>
                        • {t.label}
                      </Text>
                    ))
                  ) : (
                    <Text style={{ fontSize: 12.5, color: "#78350F", lineHeight: 18 }}>
                      {quote?.terms_text}
                    </Text>
                  )}
                </View>
              ) : null}

              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 10 }}>
                <Text style={{ fontSize: 14, fontWeight: "800", color: "#1E1540" }}>
                  Patient Contact &amp; Location (Required)
                </Text>
                <Text style={{ fontSize: 12, color: "#5B5478", lineHeight: 17 }}>
                  Admin and your assigned provider need your exact phone, email, and address before confirming.
                </Text>
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: "#344054" }}>Full Name *</Text>
                  <TextInput
                    value={contactName}
                    onChangeText={setContactName}
                    placeholder="Patient full name"
                    placeholderTextColor="#98A2B3"
                    style={{
                      borderWidth: 1,
                      borderColor: contactName.trim().length >= 2 ? "#D0D5DD" : "#FDA29B",
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 14,
                      color: "#101828",
                      backgroundColor: "#F9FAFB",
                    }}
                  />
                  <Text style={{ fontSize: 12, fontWeight: "700", color: "#344054" }}>Phone Number *</Text>
                  <TextInput
                    value={contactPhone}
                    onChangeText={setContactPhone}
                    keyboardType="phone-pad"
                    placeholder="10-digit mobile number (e.g. +919820001122)"
                    placeholderTextColor="#98A2B3"
                    style={{
                      borderWidth: 1,
                      borderColor: contactPhone.replace(/\D/g, "").length >= 10 ? "#D0D5DD" : "#FDA29B",
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 14,
                      color: "#101828",
                      backgroundColor: "#F9FAFB",
                    }}
                  />
                  <Text style={{ fontSize: 12, fontWeight: "700", color: "#344054" }}>Email Address *</Text>
                  <TextInput
                    value={contactEmail}
                    onChangeText={setContactEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    placeholder="you@example.com"
                    placeholderTextColor="#98A2B3"
                    style={{
                      borderWidth: 1,
                      borderColor: contactEmail.trim().includes("@") ? "#D0D5DD" : "#FDA29B",
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 14,
                      color: "#101828",
                      backgroundColor: "#F9FAFB",
                    }}
                  />
                  <Text style={{ fontSize: 12, fontWeight: "700", color: "#344054" }}>Full Address / Location *</Text>
                  <TextInput
                    value={contactAddress}
                    onChangeText={setContactAddress}
                    multiline
                    placeholder="Flat/House no, Building, Area, City, Pincode"
                    placeholderTextColor="#98A2B3"
                    style={{
                      borderWidth: 1,
                      borderColor: contactAddress.trim().length >= 4 ? "#D0D5DD" : "#FDA29B",
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 14,
                      color: "#101828",
                      backgroundColor: "#F9FAFB",
                      minHeight: 56,
                    }}
                  />
                </View>
                {!isContactValid ? (
                  <Text style={{ fontSize: 12, fontWeight: "600", color: "#B42318" }}>
                    All 4 contact &amp; location fields are required to send a request.
                  </Text>
                ) : null}
              </View>

              <TouchableOpacity
                accessibilityLabel="Send request"
                disabled={submitting || !isFormValid || (isFixedRate && !!quote && !termsAccepted)}
                onPress={handleSubmit}
                style={{
                  minHeight: 52,
                  borderRadius: 16,
                  backgroundColor: "#5B33D6",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: submitting || !isFormValid || (isFixedRate && !!quote && !termsAccepted) ? 0.5 : 1,
                }}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
                    {isFixedRate && quote
                      ? `Book & Pay ${formatInr(quote.total_paise / 100)} (Razorpay)`
                      : "Send request"}
                  </Text>
                )}
              </TouchableOpacity>

              <Text style={{ fontSize: 12.5, color: "#5B5478", textAlign: "center" }}>
                We will confirm availability and assign a nurse.
              </Text>
            </>
          ) : (
            /* YOUR REQUESTS LIST */
            <View style={{ gap: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: "800", color: "#5B5478", letterSpacing: 0.7 }}>
                YOUR REQUESTS
              </Text>

              {loading ? (
                <LoadingState count={3} />
              ) : requests.length === 0 ? (
                <EmptyState
                  title="No extra care requests yet"
                  description="Tap Request above to ask for extra care."
                />
              ) : (
                requests.map((r) => {
                  const typeMeta = CARE_TYPE_OPTIONS.find((o) => o.key === r.care_type) || CARE_TYPE_OPTIONS[4];
                  const IconComp = typeMeta.Icon;
                  const badge = getStatusBadge(r.status);
                  const step = getProgressStep(r.status);
                  const isClosed =
                    r.status === "patient_declined" ||
                    r.status === "admin_declined" ||
                    r.status === "cancelled" ||
                    r.status === "expired" ||
                    r.status === "NOT_AVAILABLE" ||
                    r.status === "CANCELLED";
                  const endDateIso =
                    r.duration_unit === "days" && (r.duration_value || 1) > 1
                      ? addDaysToIso(r.start_date, (r.duration_value || 1) - 1)
                      : null;
                  const dateRangeLabel = endDateIso
                    ? `${formatFriendlyDate(r.start_date, lang)} – ${formatFriendlyDate(endDateIso, lang)} · ${r.duration_text}`
                    : `${formatFriendlyDate(r.start_date, lang)} · ${r.duration_text}`;
                  const canAct = r.can_act !== false && !readOnly;

                  return (
                    <View
                      key={r.id}
                      style={{
                        backgroundColor: "#FFFFFF",
                        borderRadius: 20,
                        padding: 16,
                        gap: 12,
                      }}
                    >
                      {/* Top row */}
                      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                        <View
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 12,
                            backgroundColor: "#EDE7FF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <IconComp size={19} color="#5B33D6" />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 16, fontWeight: "700", color: "#1E1540" }}>
                            {typeMeta.label}
                          </Text>
                          <Text style={{ fontSize: 12.5, color: "#5B5478", marginTop: 2 }}>
                            {dateRangeLabel}
                          </Text>
                        </View>
                        <View
                          style={{
                            backgroundColor: badge.bg,
                            borderRadius: 999,
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: "700", color: badge.text }}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>

                      {r.note ? (
                        <Text style={{ fontSize: 13.5, color: "#1E1540", lineHeight: 19 }}>{r.note}</Text>
                      ) : null}

                      {/* Progress bar: Sent, Price ready, Confirmed */}
                      {!isClosed ? (
                        <View style={{ gap: 4 }}>
                          <View style={{ flexDirection: "row", gap: 6 }}>
                            {[1, 2, 3].map((idx) => (
                              <View
                                key={idx}
                                style={{
                                  flex: 1,
                                  height: 4,
                                  borderRadius: 2,
                                  backgroundColor: step >= idx ? "#5B33D6" : "#E5E7EB",
                                }}
                              />
                            ))}
                          </View>
                          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                            {["Sent", "Price ready", "Confirmed"].map((lbl, idx) => (
                              <Text
                                key={lbl}
                                style={{
                                  flex: 1,
                                  fontSize: 11,
                                  fontWeight: step >= idx + 1 ? "700" : "500",
                                  color: step >= idx + 1 ? "#3F1FA8" : "#6B7280",
                                  textAlign: idx === 0 ? "left" : idx === 1 ? "center" : "right",
                                }}
                              >
                                {lbl}
                              </Text>
                            ))}
                          </View>
                        </View>
                      ) : null}

                      {/* Awaiting payment action */}
                      {r.status === "awaiting_payment" ? (
                        <View style={{ backgroundColor: "#FEF3C7", borderRadius: 14, padding: 12, gap: 8 }}>
                          <Text style={{ fontSize: 14, fontWeight: "800", color: "#92400E" }}>
                            Total: {formatInr(r.price_total_paise ? r.price_total_paise / 100 : r.price_total)}
                          </Text>
                          {canAct ? (
                            <TouchableOpacity
                              onPress={() => openPayForRequest(r)}
                              style={{
                                minHeight: 44,
                                borderRadius: 12,
                                backgroundColor: "#5B33D6",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                                Pay now (UPI / QR / Card)
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ) : null}

                      {/* Paid receipt download */}
                      {(r.status === "paid" || r.payment_status === "paid") ? (
                        <TouchableOpacity
                          onPress={() => Linking.openURL(careRequestReceiptUrl(r.id)).catch(() => {})}
                          style={{
                            minHeight: 42,
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor: "#D9CEFF",
                            backgroundColor: "#F8F6FF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#3F1FA8" }}>
                            Download Payment Receipt (PDF)
                          </Text>
                        </TouchableOpacity>
                      ) : null}

                      {/* Price offered box */}
                      {r.status === "price_offered" && r.price_total != null ? (
                        <View
                          style={{
                            backgroundColor: "#F4F1FF",
                            borderRadius: 16,
                            padding: 14,
                            gap: 10,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "800", color: "#5B5478", letterSpacing: 0.6 }}>
                            PRICE FOR YOUR REQUEST
                          </Text>
                          <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                            <Text style={{ fontSize: 26, fontWeight: "800", color: "#3F1FA8" }}>
                              {formatInr(r.price_total)}
                            </Text>
                            <Text style={{ fontSize: 13, color: "#5B5478" }}>
                              for {r.duration_text}
                              {r.price_per_day != null ? ` · ${formatInr(r.price_per_day)} per day` : ""}
                            </Text>
                          </View>
                          {r.admin_message ? (
                            <Text style={{ fontSize: 13, color: "#1E1540" }}>{r.admin_message}</Text>
                          ) : null}
                          <Text style={{ fontSize: 12.5, color: "#5B5478" }}>
                            The nurse will come only after you agree.
                          </Text>

                          {canAct ? (
                            <View style={{ flexDirection: "row", gap: 10, marginTop: 2 }}>
                              <TouchableOpacity
                                accessibilityLabel="Agree and confirm"
                                disabled={busyId === r.id}
                                onPress={() => setAgreeModalItem(r)}
                                style={{
                                  flex: 1.3,
                                  minHeight: 44,
                                  borderRadius: 12,
                                  backgroundColor: "#5B33D6",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                                  Agree & confirm
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                accessibilityLabel="Decline price"
                                disabled={busyId === r.id}
                                onPress={() => handleDecline(r.id)}
                                style={{
                                  flex: 1,
                                  minHeight: 44,
                                  borderRadius: 12,
                                  borderWidth: 1,
                                  borderColor: "#D1D5DB",
                                  backgroundColor: "#FFFFFF",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>
                                  Decline
                                </Text>
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#5B5478" }}>
                              Read-only access: only the patient can agree or decline.
                            </Text>
                          )}
                        </View>
                      ) : null}

                      {/* Matching status box */}
                      {r.status === "matching" ? (
                        <View
                          style={{
                            backgroundColor: "#EDE7FF",
                            borderRadius: 14,
                            padding: 12,
                          }}
                        >
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#3F1FA8" }}>
                            Finding your staff… We will notify you as soon as someone confirms.
                          </Text>
                        </View>
                      ) : null}

                      {/* Assigned (awaiting staff acceptance — no staff name/photo yet) */}
                      {r.stage === "assigned" ? (
                        <View
                          style={{
                            backgroundColor: "#F3EFFE",
                            borderRadius: 14,
                            padding: 12,
                          }}
                        >
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#4520B8" }}>
                            Care provider assigned · Waiting for their confirmation
                          </Text>
                        </View>
                      ) : null}

                      {/* Confirmed / Accepted green box (reveals first name & photo only after acceptance) */}
                      {(r.stage === "accepted" ||
                        r.stage === "in_progress" ||
                        r.stage === "completed" ||
                        r.status === "confirmed" ||
                        r.status === "ASSIGNED") ? (
                        <View
                          style={{
                            backgroundColor: "#E6F6EC",
                            borderRadius: 14,
                            padding: 12,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                          }}
                        >
                          {r.assigned_nurse_photo_url ? (
                            <Image
                              source={{ uri: r.assigned_nurse_photo_url }}
                              style={{ width: 34, height: 34, borderRadius: 17 }}
                            />
                          ) : null}
                          <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "700", color: "#14693A" }}>
                            {r.stage === "in_progress"
                              ? "On the way"
                              : r.stage === "completed"
                                ? "Completed"
                                : "Accepted"}{" "}
                            ·{" "}
                            {r.assigned_nurse_first_name ||
                              r.matched_staff_name ||
                              r.assigned_nurse_name ||
                              "Your care provider"}{" "}
                            will visit on {formatFriendlyDate(r.start_date, lang)}.
                          </Text>
                        </View>
                      ) : null}

                      {/* Declined / Unavailable reason */}
                      {(r.status === "admin_declined" || r.status === "NOT_AVAILABLE") && r.admin_message ? (
                        <View style={{ backgroundColor: "#FFF4F3", borderRadius: 12, padding: 10 }}>
                          <Text style={{ fontSize: 13, color: "#A31F18" }}>{r.admin_message}</Text>
                        </View>
                      ) : null}

                      {/* Patient & Family Actions: Edit / Cancel (with refund policy) / Delete */}
                      {canAct ? (
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 }}>
                          {(r.status === "sent" || r.status === "awaiting_payment" || r.status === "admin_reviewing") ? (
                            <TouchableOpacity
                              disabled={busyId === r.id}
                              onPress={() => {
                                setEditReqItem(r);
                                setEditReqNote(r.note || "");
                                setEditReqDuration(r.duration_value || 1);
                              }}
                              style={{
                                paddingHorizontal: 12,
                                paddingVertical: 7,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderColor: "#DDD6FE",
                                backgroundColor: "#F5F2FC",
                              }}
                            >
                              <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#4520B8" }}>Edit</Text>
                            </TouchableOpacity>
                          ) : null}

                          {!["cancelled", "refunded", "completed", "in_progress"].includes(r.status) ? (
                            <TouchableOpacity
                              disabled={busyId === r.id}
                              onPress={() => confirmCancelWithPolicy(r)}
                              style={{
                                paddingHorizontal: 12,
                                paddingVertical: 7,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderColor: "#FDE68A",
                                backgroundColor: "#FFFBEB",
                              }}
                            >
                              <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#92400E" }}>
                                {busyId === r.id ? "Cancelling..." : "Cancel"}
                              </Text>
                            </TouchableOpacity>
                          ) : null}

                          {(r.payment_status !== "paid" &&
                            ["sent", "awaiting_payment", "cancelled", "expired", "admin_declined", "patient_declined"].includes(r.status)) ? (
                            <TouchableOpacity
                              disabled={busyId === r.id}
                              onPress={() => confirmDeleteRequest(r)}
                              style={{
                                paddingHorizontal: 12,
                                paddingVertical: 7,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderColor: "#FECACA",
                                backgroundColor: "#FEF2F2",
                              }}
                            >
                              <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#B91C1C" }}>Delete</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  );
                })
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Edit Request Modal */}
      <Modal visible={!!editReqItem} transparent animationType="fade" onRequestClose={() => setEditReqItem(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 22, padding: 18, gap: 14 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#1E1540" }}>
              Edit Request #{editReqItem?.id}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>Duration</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <TouchableOpacity
                  onPress={() => setEditReqDuration((v) => Math.max(1, v - 1))}
                  style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: "#EDE7FF", alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ fontSize: 18, fontWeight: "700", color: "#3F1FA8" }}>−</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 18, fontWeight: "800", color: "#3F1FA8" }}>{editReqDuration}</Text>
                <TouchableOpacity
                  onPress={() => setEditReqDuration((v) => Math.min(30, v + 1))}
                  style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: "#EDE7FF", alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ fontSize: 18, fontWeight: "700", color: "#3F1FA8" }}>+</Text>
                </TouchableOpacity>
              </View>
            </View>
            <TextInput
              value={editReqNote}
              onChangeText={setEditReqNote}
              multiline
              placeholder="Describe what help is needed..."
              style={{
                minHeight: 90,
                borderWidth: 1,
                borderColor: "#DDD6FE",
                borderRadius: 12,
                padding: 10,
                fontSize: 14,
                color: "#1E1540",
                textAlignVertical: "top",
                backgroundColor: "#FAF9FE",
              }}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={() => setEditReqItem(null)}
                style={{ flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: "#E5E7EB", alignItems: "center", justifyContent: "center" }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={editReqBusy}
                onPress={handleSaveEditRequest}
                style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: "#5B33D6", alignItems: "center", justifyContent: "center" }}
              >
                {editReqBusy ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* How Extra Care Works Modal */}
      <Modal visible={howItWorksOpen} transparent animationType="fade" onRequestClose={() => setHowItWorksOpen(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 22, padding: 18, gap: 12 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#1E1540" }}>How Extra Care Works</Text>
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 13.5, color: "#3B3355", lineHeight: 19 }}>
                <Text style={{ fontWeight: "800", color: "#5B33D6" }}>1. Choose Staff &amp; Shift: </Text>
                Select Nursing, Non-nursing, or Not sure, pick your start date &amp; time, and choose Hours, Full Day (8 hrs), 24-Hour, or Night.
              </Text>
              <Text style={{ fontSize: 13.5, color: "#3B3355", lineHeight: 19 }}>
                <Text style={{ fontWeight: "800", color: "#5B33D6" }}>2. See Live Total &amp; Pay: </Text>
                See the exact fee from our 4-tier rate card and pay securely via Razorpay (UPI, QR, or Card).
              </Text>
              <Text style={{ fontSize: 13.5, color: "#3B3355", lineHeight: 19 }}>
                <Text style={{ fontWeight: "800", color: "#5B33D6" }}>3. Assigned Within 24 Hours: </Text>
                Once paid, our team assigns a verified staff member in your area within 24 hours. You can see their details, chat, and view the visit report after completion.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setHowItWorksOpen(false)}
              style={{
                minHeight: 44,
                borderRadius: 12,
                backgroundColor: "#5B33D6",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* New Alarm Style Time Picker Modal */}
      <Modal visible={clockModalVisible} transparent animationType="fade" onRequestClose={() => setClockModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(18, 12, 42, 0.55)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 28, padding: 20, gap: 16, borderWidth: 1, borderColor: "#E8E3F7" }}>
            {(() => {
              const candidate = `${String(clockHour).padStart(2, "0")}:${clockMinute} ${clockAmPm}`;
              const allowed24 = isTimeAtLeast24HoursAhead(startDate, candidate);
              const shiftCheck = isStartTimeValidForShift(durationUnit, candidate);
              const allowed = allowed24 && shiftCheck.valid;
              const hours = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
              const mins = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
              return (
                <>
                  {/* Top Bar: X | New alarm | ✓ */}
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <TouchableOpacity
                      accessibilityLabel="Close time picker"
                      onPress={() => setClockModalVisible(false)}
                      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#F5F2FC", alignItems: "center", justifyContent: "center" }}
                    >
                      <X size={20} color="#1E1540" />
                    </TouchableOpacity>
                    <Text style={{ fontSize: 17, fontWeight: "800", color: "#1E1540" }}>Select Start Time</Text>
                    <TouchableOpacity
                      accessibilityLabel="Confirm time"
                      disabled={!allowed}
                      onPress={() => {
                        setStartTime(candidate);
                        setClockModalVisible(false);
                      }}
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: allowed ? "#5B33D6" : "#E5E7EB",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Check size={20} color={allowed ? "#FFFFFF" : "#9CA3AF"} />
                    </TouchableOpacity>
                  </View>

                  {/* Column Labels */}
                  <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12 }}>
                    <Text style={{ flex: 1, textAlign: "center", fontSize: 11, fontWeight: "800", color: "#5B5478", letterSpacing: 0.6 }}>
                      HOUR
                    </Text>
                    <Text style={{ width: 16 }} />
                    <Text style={{ flex: 1, textAlign: "center", fontSize: 11, fontWeight: "800", color: "#5B5478", letterSpacing: 0.6 }}>
                      MINUTE
                    </Text>
                    <Text style={{ flex: 0.9, textAlign: "center", fontSize: 11, fontWeight: "800", color: "#5B5478", letterSpacing: 0.6 }}>
                      AM / PM
                    </Text>
                  </View>

                  {/* 3-Column Scrollable Wheel */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      height: 176,
                      backgroundColor: "#FAF9FE",
                      borderRadius: 22,
                      borderWidth: 1,
                      borderColor: "#E8E3F7",
                      paddingHorizontal: 12,
                    }}
                  >
                    {/* HOUR : MINUTE Wheels with Center Highlight Band */}
                    <View
                      style={{
                        flex: 2,
                        height: 176,
                        flexDirection: "row",
                        alignItems: "center",
                        position: "relative",
                      }}
                    >
                      <View
                        pointerEvents="none"
                        style={{
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: 66,
                          height: 44,
                          borderRadius: 14,
                          backgroundColor: "#EDE7FF",
                          borderWidth: 1,
                          borderColor: "#D8CEFB",
                        }}
                      />

                      {/* Hour Wheel */}
                      <ScrollView
                        ref={hourScrollRef}
                        style={{ flex: 1, height: 176 }}
                        showsVerticalScrollIndicator={false}
                        snapToInterval={44}
                        decelerationRate="fast"
                        contentContainerStyle={{ paddingVertical: 66 }}
                      >
                        {hours.map((hr, idx) => {
                          const active = clockHour === hr;
                          return (
                            <TouchableOpacity
                              key={hr}
                              onPress={() => {
                                setClockHour(hr);
                                hourScrollRef.current?.scrollTo({ y: idx * 44, animated: true });
                              }}
                              style={{ height: 44, alignItems: "center", justifyContent: "center" }}
                            >
                              <Text
                                style={{
                                  fontSize: active ? 26 : 18,
                                  fontWeight: active ? "800" : "600",
                                  color: active ? "#3F1FA8" : "#9CA3AF",
                                }}
                              >
                                {String(hr).padStart(2, "0")}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>

                      <Text style={{ fontSize: 26, fontWeight: "800", color: "#3F1FA8", width: 16, textAlign: "center" }}>:</Text>

                      {/* Minute Wheel */}
                      <ScrollView
                        ref={minScrollRef}
                        style={{ flex: 1, height: 176 }}
                        showsVerticalScrollIndicator={false}
                        snapToInterval={44}
                        decelerationRate="fast"
                        contentContainerStyle={{ paddingVertical: 66 }}
                      >
                        {mins.map((mn, idx) => {
                          const active = clockMinute === mn;
                          return (
                            <TouchableOpacity
                              key={mn}
                              onPress={() => {
                                setClockMinute(mn);
                                minScrollRef.current?.scrollTo({ y: idx * 44, animated: true });
                              }}
                              style={{ height: 44, alignItems: "center", justifyContent: "center" }}
                            >
                              <Text
                                style={{
                                  fontSize: active ? 26 : 18,
                                  fontWeight: active ? "800" : "600",
                                  color: active ? "#3F1FA8" : "#9CA3AF",
                                }}
                              >
                                {mn}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>

                    {/* AM / PM Column (cleanly separated from highlight band) */}
                    <View style={{ flex: 0.9, height: 176, justifyContent: "center", gap: 10, paddingLeft: 10 }}>
                      {(["AM", "PM"] as const).map((ap) => {
                        const active = clockAmPm === ap;
                        return (
                          <TouchableOpacity
                            key={ap}
                            onPress={() => setClockAmPm(ap)}
                            style={{
                              height: 44,
                              borderRadius: 12,
                              alignItems: "center",
                              justifyContent: "center",
                              borderWidth: 1,
                              borderColor: active ? "#5B33D6" : "#E8E3F7",
                              backgroundColor: active ? "#5B33D6" : "#FFFFFF",
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 16,
                                fontWeight: "800",
                                color: active ? "#FFFFFF" : "#5B5478",
                              }}
                            >
                              {ap}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {!shiftCheck.valid ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: "#B3261E", textAlign: "center" }}>
                      {shiftCheck.hint}
                    </Text>
                  ) : !allowed24 ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: "#B3261E", textAlign: "center" }}>
                      {candidate} is less than 24 hours from now. Pick a later time or date.
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#5B5478", textAlign: "center" }}>
                      Tap any hour/minute or scroll, then tap ✓ ({candidate})
                    </Text>
                  )}
                </>
              );
            })()}
          </View>
        </View>
      </Modal>

      {/* Date Picker Modal */}
      <Modal visible={pickerVisible} transparent animationType="fade" onRequestClose={() => setPickerVisible(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
            {renderCalendarGrid()}
            <TouchableOpacity
              onPress={() => setPickerVisible(false)}
              style={{
                minHeight: 44,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "#E5E7EB",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Agree Confirmation Modal */}
      <Modal
        visible={Boolean(agreeModalItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setAgreeModalItem(null)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 20, gap: 14 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#1E1540" }}>
              Confirm {formatInr(agreeModalItem?.price_total)} for{" "}
              {agreeModalItem ? formatFriendlyDate(agreeModalItem.start_date, lang) : ""} ({agreeModalItem?.duration_text})?
            </Text>
            <Text style={{ fontSize: 13.5, color: "#5B5478" }}>
              Once you confirm, we will assign your care provider and schedule the visit(s).
            </Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={() => setAgreeModalItem(null)}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#D1D5DB",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmAgree}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  backgroundColor: "#5B33D6",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* What is the difference? Modal */}
      <Modal
        visible={diffModalType !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setDiffModalType(null)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(15, 23, 42, 0.5)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 }}>
            {(() => {
              const copy = STAFF_DIFF_COPY[lang] || STAFF_DIFF_COPY.en;
              const isNursing = diffModalType === "nursing";
              const title = isNursing ? copy.nursingTitle : copy.nonNursingTitle;
              const canList = isNursing ? copy.nursingCan : copy.nonNursingCan;
              const cannotList = isNursing ? copy.nursingCannot : copy.nonNursingCannot;
              return (
                <>
                  <Text style={{ fontSize: 18, fontWeight: "800", color: "#1E1540" }}>{title}</Text>
                  <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#14693A" }}>{copy.canDo}</Text>
                  {canList.map((item) => (
                    <Text key={item} style={{ fontSize: 13.5, color: "#1E1540" }}>✓ {item}</Text>
                  ))}
                  <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#B3261E", marginTop: 4 }}>{copy.cannotDo}</Text>
                  {cannotList.map((item) => (
                    <Text key={item} style={{ fontSize: 13.5, color: "#5B5478" }}>✕ {item}</Text>
                  ))}
                  <TouchableOpacity
                    onPress={() => setDiffModalType(null)}
                    style={{ minHeight: 46, borderRadius: 12, backgroundColor: "#5B33D6", alignItems: "center", justifyContent: "center", marginTop: 8 }}
                  >
                    <Text style={{ fontWeight: "700", color: "#FFFFFF" }}>Got it</Text>
                  </TouchableOpacity>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>

      {/* UPI Pay & Receipt Modal */}
      <Modal
        visible={payModalReq !== null}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setCheckoutVisible(false);
          setPayModalReq(null);
        }}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(15, 23, 42, 0.5)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 }}>
            {(() => {
              const copy =
                lang === "mr"
                  ? {
                      title: "पेमेंट करा",
                      paidTitle: "पेमेंट यशस्वी",
                      testMode: "टेस्ट मोड",
                      payBtn: "UPI / कार्ड / नेट बँकिंगने पैसे भरा",
                      scanQr: "कोणत्याही UPI ॲपने स्कॅन करा",
                      expiresIn: "कालबाह्य होण्याची वेळ",
                      expiredMsg: "QR किंवा पेमेंट सत्र कालबाह्य झाले.",
                      getNewQr: "नवीन QR मिळवा",
                      failedMsg: "पेमेंट अयशस्वी झाले. कृपया पुन्हा प्रयत्न करा.",
                      retry: "पुन्हा प्रयत्न करा",
                      paidFinding: "पेमेंट मिळाले, तुमच्यासाठी स्टाफ शोधत आहोत…",
                      viewStatus: "स्थिती पहा",
                      close: "बंद करा",
                    }
                  : lang === "hi"
                  ? {
                      title: "भुगतान करें",
                      paidTitle: "भुगतान सफल",
                      testMode: "टेस्ट मोड",
                      payBtn: "UPI / कार्ड / नेट बैंकिंग से भुगतान करें",
                      scanQr: "किसी भी UPI ऐप से स्कैन करें",
                      expiresIn: "समाप्ति समय",
                      expiredMsg: "QR या भुगतान सत्र समाप्त हो गया।",
                      getNewQr: "नया QR प्राप्त करें",
                      failedMsg: "भुगतान विफल रहा। कृपया पुनः प्रयास करें।",
                      retry: "पुनः प्रयास करें",
                      paidFinding: "भुगतान प्राप्त हुआ, आपके लिए स्टाफ खोज रहे हैं…",
                      viewStatus: "स्थिति देखें",
                      close: "बंद करें",
                    }
                  : {
                      title: "Complete Payment",
                      paidTitle: "Payment Successful",
                      testMode: "Test mode",
                      payBtn: "Pay with UPI / Card / Net banking",
                      scanQr: "Scan with any UPI app",
                      expiresIn: "Expires in",
                      expiredMsg: "QR or payment session expired.",
                      getNewQr: "Get new QR",
                      failedMsg: "Payment failed. Please try again.",
                      retry: "Retry",
                      paidFinding: "Payment received, finding your staff…",
                      viewStatus: "View status",
                      close: "Close",
                    };
              const secsLeft = paymentInfo?.expires_at
                ? Math.max(0, Math.floor((Date.parse(paymentInfo.expires_at) - payNowTick) / 1000))
                : 0;
              const mm = String(Math.floor(secsLeft / 60)).padStart(2, "0");
              const ss = String(secsLeft % 60).padStart(2, "0");
              const isExpired = paymentInfo?.status === "expired" || (paymentInfo?.status === "pending" && Boolean(paymentInfo?.expires_at) && secsLeft <= 0);
              const isFailed = paymentInfo?.status === "failed";
              return (
                <>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 18, fontWeight: "800", color: "#1E1540" }}>
                      {paymentInfo?.status === "paid" ? copy.paidTitle : copy.title}
                    </Text>
                    {paymentInfo?.test_mode ? (
                      <View style={{ backgroundColor: "#FEF3C7", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                        <Text style={{ fontSize: 11.5, fontWeight: "800", color: "#92400E" }}>{copy.testMode}</Text>
                      </View>
                    ) : null}
                  </View>
                  {payError ? <Text style={{ fontSize: 13, color: "#B3261E", fontWeight: "700" }}>{payError}</Text> : null}
                  {payBusy && !paymentInfo ? (
                    <ActivityIndicator color="#5B33D6" />
                  ) : paymentInfo ? (
                    <>
                      <Text style={{ fontSize: 26, fontWeight: "800", color: "#3F1FA8" }}>
                        {formatInr(paymentInfo.amount_paise / 100)}
                      </Text>
                      {paymentInfo.status === "paid" ? (
                        <View style={{ backgroundColor: "#E6F6EC", borderRadius: 14, padding: 14, gap: 8 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <ShieldCheck size={20} color="#14693A" />
                            <Text style={{ fontSize: 15, fontWeight: "800", color: "#14693A", flex: 1 }}>
                              Request sent &amp; payment done! Staff will be assigned within 24 hours.
                            </Text>
                          </View>
                          <Text style={{ fontSize: 12.5, color: "#14693A" }}>
                            Receipt {paymentInfo.receipt_number} · Ref {paymentInfo.gateway_payment_id}
                          </Text>
                          <TouchableOpacity
                            onPress={() => payModalReq && Linking.openURL(careRequestReceiptUrl(payModalReq.id)).catch(() => {})}
                            style={{ minHeight: 42, borderRadius: 10, backgroundColor: "#14693A", alignItems: "center", justifyContent: "center", marginTop: 2 }}
                          >
                            <Text style={{ color: "#FFFFFF", fontWeight: "700" }}>Download Receipt (PDF)</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => {
                              setPayModalReq(null);
                              setViewMode("requests");
                            }}
                            style={{ minHeight: 42, borderRadius: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#14693A", alignItems: "center", justifyContent: "center" }}
                          >
                            <Text style={{ color: "#14693A", fontWeight: "700" }}>{copy.viewStatus}</Text>
                          </TouchableOpacity>
                        </View>
                      ) : isExpired ? (
                        <View style={{ backgroundColor: "#FEF3C7", borderRadius: 14, padding: 14, gap: 10 }}>
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#92400E" }}>
                            {copy.expiredMsg}
                          </Text>
                          <TouchableOpacity
                            disabled={payBusy}
                            onPress={() => payModalReq && openPayForRequest(payModalReq)}
                            style={{ minHeight: 44, borderRadius: 12, backgroundColor: "#5B33D6", alignItems: "center", justifyContent: "center", opacity: payBusy ? 0.6 : 1 }}
                          >
                            <Text style={{ color: "#FFFFFF", fontWeight: "700" }}>{copy.getNewQr}</Text>
                          </TouchableOpacity>
                        </View>
                      ) : isFailed ? (
                        <View style={{ backgroundColor: "#FDE8E6", borderRadius: 14, padding: 14, gap: 10 }}>
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#B3261E" }}>
                            {paymentInfo.failure_reason || copy.failedMsg}
                          </Text>
                          <TouchableOpacity
                            disabled={payBusy}
                            onPress={() => payModalReq && openPayForRequest(payModalReq)}
                            style={{ minHeight: 44, borderRadius: 12, backgroundColor: "#5B33D6", alignItems: "center", justifyContent: "center", opacity: payBusy ? 0.6 : 1 }}
                          >
                            <Text style={{ color: "#FFFFFF", fontWeight: "700" }}>{copy.retry}</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <>
                          {refundPolicy?.enabled !== false && refundPolicy && refundPolicy.tiers.length > 0 ? (
                            <View
                              style={{
                                backgroundColor: "#FFFBEB",
                                borderRadius: 12,
                                borderWidth: 1,
                                borderColor: "#FDE68A",
                                padding: 11,
                                gap: 4,
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: "800", color: "#92400E" }}>
                                Cancellation & Refund Policy (v{refundPolicy.version})
                              </Text>
                              {refundPolicy.tiers.map((t) => (
                                <Text key={t.id} style={{ fontSize: 12, color: "#78350F", lineHeight: 17 }}>
                                  • {t.label}
                                </Text>
                              ))}
                            </View>
                          ) : null}
                          {paymentInfo.provider === "razorpay" ? (
                            <>
                              <TouchableOpacity
                                disabled={payBusy || checkoutVisible || !paymentInfo.key_id}
                                onPress={() => {
                                  setPayError("");
                                  setCheckoutVisible(true);
                                }}
                                style={{
                                  minHeight: 50,
                                  borderRadius: 14,
                                  backgroundColor: "#5B33D6",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  opacity: payBusy || checkoutVisible ? 0.55 : 1,
                                }}
                              >
                                <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "800" }}>
                                  {copy.payBtn}
                                </Text>
                              </TouchableOpacity>
                              {paymentInfo.qr_image_url ? (
                                <View style={{ backgroundColor: "#F8F6FF", borderRadius: 14, padding: 14, alignItems: "center", gap: 8 }}>
                                  <Text style={{ fontSize: 13, fontWeight: "700", color: "#1E1540" }}>
                                    {copy.scanQr}
                                  </Text>
                                  <Image
                                    source={{ uri: paymentInfo.qr_image_url }}
                                    style={{ width: 180, height: 180, borderRadius: 12, backgroundColor: "#FFFFFF" }}
                                    resizeMode="contain"
                                  />
                                  {paymentInfo.expires_at ? (
                                    <Text style={{ fontSize: 12, fontWeight: "700", color: "#5B5478" }}>
                                      {copy.expiresIn}: {mm}:{ss}
                                    </Text>
                                  ) : null}
                                </View>
                              ) : null}
                            </>
                          ) : null}
                          <TouchableOpacity
                            disabled={payBusy}
                            onPress={refreshPaymentStatus}
                            style={{ minHeight: 42, borderRadius: 12, borderWidth: 1, borderColor: "#D1D5DB", alignItems: "center", justifyContent: "center" }}
                          >
                            <Text style={{ fontWeight: "700", color: "#1E1540" }}>Check payment status</Text>
                          </TouchableOpacity>
                          {paymentInfo.provider === "mock" && paymentInfo.test_mode ? (
                            <View style={{ flexDirection: "row", gap: 8 }}>
                              <TouchableOpacity
                                disabled={payBusy}
                                onPress={() => handleMockPay("paid")}
                                style={{ flex: 1, minHeight: 40, borderRadius: 10, backgroundColor: "#E6F6EC", alignItems: "center", justifyContent: "center" }}
                              >
                                <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#14693A" }}>Test: Mark Paid</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                disabled={payBusy}
                                onPress={() => handleMockPay("failed")}
                                style={{ flex: 1, minHeight: 40, borderRadius: 10, backgroundColor: "#FDE8E6", alignItems: "center", justifyContent: "center" }}
                              >
                                <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#B3261E" }}>Test: Fail</Text>
                              </TouchableOpacity>
                            </View>
                          ) : null}
                        </>
                      )}
                    </>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => {
                      setCheckoutVisible(false);
                      setPayModalReq(null);
                    }}
                    style={{ minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: "#E5E7EB", alignItems: "center", justifyContent: "center" }}
                  >
                    <Text style={{ fontWeight: "700", color: "#1E1540" }}>{copy.close}</Text>
                  </TouchableOpacity>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>
      {payModalReq && paymentInfo?.provider === "razorpay" && paymentInfo.key_id ? (
        <RazorpayCheckoutModal
          visible={checkoutVisible}
          keyId={paymentInfo.key_id}
          orderId={paymentInfo.gateway_order_id}
          amountPaise={paymentInfo.amount_paise}
          currency={paymentInfo.currency}
          description={`VivoQuest Extra Care #${payModalReq.id}`}
          onSuccess={async (res) => {
            setCheckoutVisible(false);
            setPayBusy(true);
            setPayError("");
            try {
              const verified = await verifyCareRequestRazorpayPayment(token, payModalReq.id, res);
              setPaymentInfo(verified);
              await load(true);
            } catch (e: unknown) {
              setPayError(e instanceof Error ? e.message : "Could not verify payment.");
            } finally {
              setPayBusy(false);
            }
          }}
          onFailed={(reason) => {
            setCheckoutVisible(false);
            setPayError(reason || "Payment failed. Please try again.");
            refreshPaymentStatus();
          }}
          onDismiss={() => {
            setCheckoutVisible(false);
            setPayError("Checkout cancelled. You can retry anytime.");
          }}
        />
      ) : null}
    </View>
  );
}
