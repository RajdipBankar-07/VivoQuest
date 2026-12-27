"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { Upload, FileText, X, CheckCircle2, AlertTriangle, ArrowLeft } from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { useLanguage } from "@/i18n/LanguageContext";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);

const COPY = {
  en: {
    eyebrow: "UPLOAD PRESCRIPTION",
    title: "Share your discharge summary. We plan the care at home.",
    subtitle:
      "A VivoQuest care coordinator reads your document, schedules the nurse visits and shares the plan with you.",
    steps: [
      { n: "1", title: "Share your details and the document", sub: "Discharge summary or prescription, as PDF or photo." },
      { n: "2", title: "We call you within 2 hours", sub: "Between 8 am and 8 pm. We read the plan with you." },
      { n: "3", title: "You get a plan and a payment link", sub: "Visits, dates, nurse and total amount, on WhatsApp." },
      { n: "4", title: "Pay and install the app", sub: "Your visits and care plan appear in the app." },
    ],
    emergency: "In an emergency do not use this form. Call your local emergency number.",
    cardTitle: "Your details",
    fullName: "Full name *",
    fullNamePh: "Patient or family member name",
    mobile: "Mobile number *",
    mobilePh: "10-digit number",
    email: "Email *",
    emailPh: "you@example.com",
    address: "Address *",
    addressPh: "House, street, area",
    city: "City *",
    cityPh: "Select city",
    pincode: "Pincode",
    pincodePh: "400001",
    forLabel: "I am sending this for",
    forSelf: "Myself",
    forFamily: "A family member",
    patientNameOpt: "Patient's name (optional)",
    patientNameOptPh: "Patient's full name",
    dropTitle: "Drop files here or",
    browse: "browse",
    dropSub: "PDF or photo. Up to 5 files, 10 MB each.",
    ready: "Ready",
    uploading: "Uploading",
    consent:
      "I agree that VivoQuest may read this document, store it privately and contact me by call or WhatsApp. If I send it for someone else, I have their permission.",
    submit: "Send to VivoQuest",
    submitting: "Sending...",
    slaLine: "We will call you within 2 hours (8 am to 8 pm).",
    confirmTitle: "Thank you. Your document is with VivoQuest.",
    confirmCaseLabel: "Case number",
    confirmSla: "We will call you within 2 hours (8 am to 8 pm).",
    confirmNote: "Please keep this case number handy when our care coordinator calls you.",
    backHome: "Back to home",
    uploadAnother: "Upload another document",
    errFileType: "Only PDF, JPG, or PNG files are allowed.",
    errFileSize: "Each file must be 10 MB or smaller.",
    errFileCount: "You can upload up to 5 files.",
    errNoFiles: "Please attach at least one prescription or discharge summary.",
    errConsent: "Please agree to the privacy and contact consent.",
    errRequired: "Please fill in all required fields.",
  },
  mr: {
    eyebrow: "प्रिस्क्रिप्शन अपलोड",
    title: "तुमचा डिस्चार्ज समरी शेअर करा. आम्ही घरच्या घरी काळजीचे नियोजन करतो.",
    subtitle:
      "VivoQuest केअर कोऑर्डिनेटर तुमचे कागदपत्र वाचतात, नर्स व्हिजिट्स ठरवतात आणि प्लॅन तुमच्याशी शेअर करतात.",
    steps: [
      { n: "1", title: "तुमची माहिती आणि कागदपत्र शेअर करा", sub: "डिस्चार्ज समरी किंवा प्रिस्क्रिप्शन (PDF किंवा फोटो)." },
      { n: "2", title: "आम्ही २ तासांत कॉल करतो", sub: "सकाळी ८ ते रात्री ८ दरम्यान. आम्ही तुमच्यासोबत प्लॅन वाचतो." },
      { n: "3", title: "तुम्हाला प्लॅन आणि पेमेंट लिंक मिळते", sub: "व्हिजिट्स, तारखा, नर्स आणि एकूण रक्कम WhatsApp वर." },
      { n: "4", title: "पेमेंट करा आणि अ‍ॅप इन्स्टॉल करा", sub: "तुमच्या व्हिजिट्स आणि केअर प्लॅन अ‍ॅपमध्ये दिसतात." },
    ],
    emergency: "तातडीच्या परिस्थितीत हा फॉर्म वापरू नका. तुमच्या स्थानिक आपत्कालीन क्रमांकावर कॉल करा.",
    cardTitle: "तुमची माहिती",
    fullName: "पूर्ण नाव *",
    fullNamePh: "रुग्ण किंवा कुटुंबातील सदस्याचे नाव",
    mobile: "मोबाईल नंबर *",
    mobilePh: "१० अंकी नंबर",
    email: "ईमेल *",
    emailPh: "you@example.com",
    address: "पत्ता *",
    addressPh: "घर, रस्ता, परिसर",
    city: "शहर *",
    cityPh: "शहर निवडा",
    pincode: "पिनकोड",
    pincodePh: "400001",
    forLabel: "मी हे कोणासाठी पाठवत आहे",
    forSelf: "स्वतःसाठी",
    forFamily: "कुटुंबातील सदस्यासाठी",
    patientNameOpt: "रुग्णाचे नाव (ऐच्छिक)",
    patientNameOptPh: "रुग्णाचे पूर्ण नाव",
    dropTitle: "फायली येथे ड्रॉप करा किंवा",
    browse: "निवडा",
    dropSub: "PDF किंवा फोटो. कमाल ५ फायली, प्रत्येकी १० MB पर्यंत.",
    ready: "तयार",
    uploading: "अपलोड होत आहे",
    consent:
      "VivoQuest ने हे कागदपत्र वाचावे, खाजगीरित्या जतन करावे आणि मला कॉल किंवा WhatsApp द्वारे संपर्क साधावा याला माझी संमती आहे. मी दुसऱ्यासाठी पाठवत असल्यास, त्यांची परवानगी माझ्याकडे आहे.",
    submit: "VivoQuest कडे पाठवा",
    submitting: "पाठवत आहे...",
    slaLine: "आम्ही २ तासांत कॉल करू (सकाळी ८ ते रात्री ८).",
    confirmTitle: "धन्यवाद. तुमचे कागदपत्र VivoQuest कडे पोहोचले आहे.",
    confirmCaseLabel: "केस क्रमांक",
    confirmSla: "आम्ही २ तासांत कॉल करू (सकाळी ८ ते रात्री ८).",
    confirmNote: "आमचे केअर कोऑर्डिनेटर कॉल करतील तेव्हा हा केस क्रमांक जवळ ठेवा.",
    backHome: "मुख्यपृष्ठावर जा",
    uploadAnother: "दुसरे कागदपत्र अपलोड करा",
    errFileType: "फक्त PDF, JPG किंवा PNG फायलीच अपलोड करता येतील.",
    errFileSize: "प्रत्येक फाइल १० MB किंवा त्यापेक्षा लहान असावी.",
    errFileCount: "तुम्ही कमाल ५ फायली अपलोड करू शकता.",
    errNoFiles: "कृपया किमान एक प्रिस्क्रिप्शन किंवा डिस्चार्ज समरी जोडा.",
    errConsent: "कृपया गोपनीयता आणि संपर्काच्या संमतीला होकार द्या.",
    errRequired: "कृपया सर्व आवश्यक माहिती भरा.",
  },
};

export default function UploadPrescriptionPage() {
  const { lang } = useLanguage();
  const c = lang === "mr" ? COPY.mr : COPY.en;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Mumbai");
  const [pincode, setPincode] = useState("");
  const [forWhom, setForWhom] = useState<"self" | "family">("self");
  const [patientName, setPatientName] = useState("");
  const [consent, setConsent] = useState(false);
  const [consentText, setConsentText] = useState(c.consent);
  const [websiteHp, setWebsiteHp] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ caseNumber: string; sla: string } | null>(null);

  useEffect(() => {
    if (lang !== "en") {
      setConsentText(c.consent);
      return;
    }
    fetch(`${API_URL}/public/legal/consent`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.text) setConsentText(d.text);
      })
      .catch(() => {});
  }, [lang, c.consent]);

  const addFiles = (incoming: FileList | File[]) => {
    setError(null);
    const next = [...files];
    for (const f of Array.from(incoming)) {
      if (next.length >= MAX_FILES) {
        setError(c.errFileCount);
        break;
      }
      const lower = f.name.toLowerCase();
      const typeOk =
        ALLOWED_TYPES.has(f.type) ||
        lower.endsWith(".pdf") ||
        lower.endsWith(".jpg") ||
        lower.endsWith(".jpeg") ||
        lower.endsWith(".png");
      if (!typeOk) {
        setError(c.errFileType);
        continue;
      }
      if (f.size > MAX_BYTES) {
        setError(c.errFileSize);
        continue;
      }
      next.push(f);
    }
    setFiles(next);
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || !phone.trim() || !email.trim() || !address.trim() || !city) {
      setError(c.errRequired);
      return;
    }
    if (files.length === 0) {
      setError(c.errNoFiles);
      return;
    }
    if (!consent) {
      setError(c.errConsent);
      return;
    }

    const formData = new FormData();
    formData.append("full_name", fullName.trim());
    formData.append("phone", phone.trim());
    formData.append("email", email.trim());
    formData.append("address", address.trim());
    formData.append("city", city);
    formData.append("pincode", pincode.trim());
    formData.append("for_whom", forWhom);
    if (forWhom === "family" && patientName.trim()) {
      formData.append("patient_name", patientName.trim());
    }
    formData.append("consent_agreed", "true");
    formData.append("source_page", "/upload-prescription");
    formData.append("website_hp", websiteHp);
    for (const f of files) {
      formData.append("files", f);
    }

    setSubmitting(true);
    setProgress(5);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/public/care-cases`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.min(95, Math.round((ev.loaded / ev.total) * 100));
        setProgress(pct);
      }
    };
    xhr.onload = () => {
      setSubmitting(false);
      if (xhr.status >= 200 && xhr.status < 300) {
        setProgress(100);
        try {
          const data = JSON.parse(xhr.responseText);
          setConfirmed({
            caseNumber: data.case_number || "VQ-CC-NEW",
            sla: data.callback_sla || c.confirmSla,
          });
        } catch {
          setConfirmed({ caseNumber: "VQ-CC-NEW", sla: c.confirmSla });
        }
      } else {
        setProgress(0);
        try {
          const errData = JSON.parse(xhr.responseText);
          setError(errData.detail || "Upload failed. Please check your details.");
        } catch {
          setError("Upload failed. Please try again.");
        }
      }
    };
    xhr.onerror = () => {
      setSubmitting(false);
      setProgress(0);
      setError("Network error. Please check your connection and try again.");
    };
    xhr.send(formData);
  };

  const resetForm = () => {
    setFullName("");
    setPhone("");
    setEmail("");
    setAddress("");
    setCity("Mumbai");
    setPincode("");
    setForWhom("self");
    setConsent(false);
    setFiles([]);
    setProgress(0);
    setError(null);
    setConfirmed(null);
  };

  return (
    <div className="min-h-screen bg-[#F7F5FF] text-[#1E1636] flex flex-col">
      <SiteHeader />

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
          {/* Left column: instructions */}
          <div className="lg:col-span-6 space-y-6">
            <div>
              <p className="text-xs font-bold tracking-wider text-[#4520B8] uppercase">{c.eyebrow}</p>
              <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#1E1636] sm:text-4xl leading-tight">
                {c.title}
              </h1>
              <p className="mt-3 text-base text-[#4B5565] leading-relaxed">{c.subtitle}</p>
            </div>

            <div className="space-y-4 pt-2">
              {c.steps.map((s) => (
                <div key={s.n} className="flex items-start gap-3.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#4520B8] text-xs font-bold text-white">
                    {s.n}
                  </span>
                  <div>
                    <div className="text-sm font-bold text-[#1E1636]">{s.title}</div>
                    <div className="text-sm text-[#4B5565]">{s.sub}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-[#F3D9B1] bg-[#FFF4E0] px-4 py-3 text-sm text-[#7C4A03]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
              <span>{c.emergency}</span>
            </div>
          </div>

          {/* Right column: form or confirmation */}
          <div className="lg:col-span-6">
            <div className="rounded-3xl border border-[#E6E0F5] bg-white p-6 shadow-xl shadow-[#4520B8]/5 sm:p-8">
              {confirmed ? (
                <div className="py-6 text-center space-y-4">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E6F4EC] text-[#1B6E3C]">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h2 className="text-xl font-bold text-[#1E1636]">{c.confirmTitle}</h2>
                  <div className="mx-auto inline-block rounded-2xl border border-[#D8D2EC] bg-[#F7F5FF] px-6 py-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-[#4B5565]">
                      {c.confirmCaseLabel}
                    </div>
                    <div className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#4520B8]">
                      {confirmed.caseNumber}
                    </div>
                  </div>
                  <p className="text-sm font-semibold text-[#1E1636]">{c.confirmSla}</p>
                  <p className="text-xs text-[#4B5565]">{c.confirmNote}</p>
                  <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
                    <Link
                      href="/"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D8D2EC] px-4 py-2.5 text-sm font-semibold text-[#1E1636] hover:bg-[#F7F5FF]"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      {c.backHome}
                    </Link>
                    <button
                      type="button"
                      onClick={resetForm}
                      className="inline-flex items-center justify-center rounded-xl bg-[#4520B8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#3A1A9C]"
                    >
                      {c.uploadAnother}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <h2 className="text-lg font-bold text-[#1E1636]">{c.cardTitle}</h2>

                  {/* Honeypot field */}
                  <input
                    type="text"
                    name="website_hp"
                    value={websiteHp}
                    onChange={(e) => setWebsiteHp(e.target.value)}
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    className="hidden"
                  />

                  <div>
                    <label className="block text-xs font-semibold text-[#1E1636] mb-1">{c.fullName}</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={c.fullNamePh}
                      className="w-full rounded-xl border border-[#D8D2EC] px-3.5 py-2.5 text-sm text-[#1E1636] placeholder:text-[#9CA3AF] focus:border-[#6D42E8] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-[#1E1636] mb-1">{c.mobile}</label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={c.mobilePh}
                        className="w-full rounded-xl border border-[#D8D2EC] px-3.5 py-2.5 text-sm text-[#1E1636] placeholder:text-[#9CA3AF] focus:border-[#6D42E8] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1E1636] mb-1">{c.email}</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={c.emailPh}
                        className="w-full rounded-xl border border-[#D8D2EC] px-3.5 py-2.5 text-sm text-[#1E1636] placeholder:text-[#9CA3AF] focus:border-[#6D42E8] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1E1636] mb-1">{c.address}</label>
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={c.addressPh}
                      className="w-full rounded-xl border border-[#D8D2EC] px-3.5 py-2.5 text-sm text-[#1E1636] placeholder:text-[#9CA3AF] focus:border-[#6D42E8] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-[#1E1636] mb-1">{c.city}</label>
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full rounded-xl border border-[#D8D2EC] bg-white px-3.5 py-2.5 text-sm text-[#1E1636] focus:border-[#6D42E8] focus:outline-none"
                      >
                        <option value="Mumbai">Mumbai</option>
                        <option value="Thane">Thane</option>
                        <option value="Navi Mumbai">Navi Mumbai</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1E1636] mb-1">{c.pincode}</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={pincode}
                        onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
                        placeholder={c.pincodePh}
                        className="w-full rounded-xl border border-[#D8D2EC] px-3.5 py-2.5 text-sm text-[#1E1636] placeholder:text-[#9CA3AF] focus:border-[#6D42E8] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[#1E1636] mb-1.5">{c.forLabel}</span>
                    <div className="flex flex-wrap gap-2">
                      {(["self", "family"] as const).map((opt) => {
                        const active = forWhom === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setForWhom(opt)}
                            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                              active
                                ? "bg-[#4520B8] text-white"
                                : "bg-[#EAE4FF] text-[#4520B8] hover:bg-[#DCD2FF]"
                            }`}
                          >
                            {opt === "self" ? c.forSelf : c.forFamily}
                          </button>
                        );
                      })}
                    </div>
                    {forWhom === "family" && (
                      <div className="mt-2.5">
                        <label className="block text-xs font-semibold text-[#1E1636] mb-1">{c.patientNameOpt}</label>
                        <input
                          type="text"
                          value={patientName}
                          onChange={(e) => setPatientName(e.target.value)}
                          placeholder={c.patientNameOptPh}
                          className="w-full rounded-xl border border-[#D8D2EC] px-3.5 py-2.5 text-sm text-[#1E1636] placeholder:text-[#9CA3AF] focus:border-[#6D42E8] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  {/* Drag and drop upload zone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`cursor-pointer rounded-2xl border-2 border-dashed p-5 text-center transition ${
                      dragOver
                        ? "border-[#4520B8] bg-[#F3F0FF]"
                        : "border-[#C9B8FF] bg-[#FAF9FF] hover:border-[#6D42E8]"
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) addFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                    <Upload className="mx-auto h-5 w-5 text-[#4520B8]" />
                    <div className="mt-2 text-sm font-semibold text-[#1E1636]">
                      {c.dropTitle} <span className="text-[#4520B8] underline">{c.browse}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-[#4B5565]">{c.dropSub}</div>
                  </div>

                  {/* Selected files + progress */}
                  {files.length > 0 && (
                    <div className="space-y-2">
                      {files.map((f, idx) => (
                        <div
                          key={`${f.name}-${idx}`}
                          className="rounded-xl border border-[#E6E0F5] bg-[#FAF9FF] px-3 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="inline-flex h-7 w-9 shrink-0 items-center justify-center rounded-md bg-[#EAE4FF] text-[10px] font-bold text-[#4520B8]">
                                {f.name.toLowerCase().endsWith(".pdf") ? "PDF" : "IMG"}
                              </span>
                              <span className="truncate text-xs font-semibold text-[#1E1636]">{f.name}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="rounded-full bg-[#E6F4EC] px-2 py-0.5 text-[11px] font-semibold text-[#1B6E3C]">
                                {submitting ? `${c.uploading} ${progress}%` : c.ready}
                              </span>
                              {!submitting && (
                                <button
                                  type="button"
                                  onClick={() => removeFile(idx)}
                                  aria-label="Remove file"
                                  className="text-[#4B5565] hover:text-[#B42332]"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </div>
                          {submitting && (
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E6E0F5]">
                              <div
                                className="h-full bg-[#1B6E3C] transition-all duration-150"
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Consent */}
                  <label className="flex items-start gap-2.5 text-xs text-[#4B5565] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#D8D2EC] text-[#4520B8] focus:ring-[#6D42E8]"
                    />
                    <span>{consentText}</span>
                  </label>

                  {error && (
                    <div className="rounded-xl border border-[#F5C2C7] bg-[#FBE9EA] px-3.5 py-2.5 text-xs font-semibold text-[#B42332]">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-[#4520B8] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#3A1A9C] disabled:opacity-60"
                  >
                    {submitting ? c.submitting : c.submit}
                  </button>

                  <p className="text-center text-xs text-[#4B5565]">{c.slaLine}</p>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
