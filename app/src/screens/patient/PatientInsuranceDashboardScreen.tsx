import React, { useCallback, useEffect, useState } from "react";
import { Modal, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import {
  Activity,
  BookOpen,
  ChevronRight,
  ClipboardList,
  FilePlus2,
  FileText,
  Headphones,
  History,
  PlusCircle,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { fetchInsuranceDashboard, InsuranceDashboardResponse } from "../../api";
import { ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import { formatInrFromPaise, INS_COLORS, InsuranceHeader } from "./insuranceShared";

export type InsuranceRoute =
  | "dashboard"
  | "policies"
  | "add_policy"
  | "documents"
  | "review"
  | "claims"
  | "create_claim"
  | "claim_detail"
  | "payments_refunds";

export default function PatientInsuranceDashboardScreen({
  token,
  lang = "en",
  onBack,
  onNavigate,
  onOpenSupport,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
  onNavigate: (route: InsuranceRoute, claimId?: number) => void;
  onOpenSupport: () => void;
}) {
  const [data, setData] = useState<InsuranceDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [guideMode, setGuideMode] = useState<"how_it_works" | "how_to_apply" | null>(null);
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });

  const guideContent = (() => {
    if (lang === "mr") {
      return {
        howItWorksBtn: "हे कसे कार्य करते?",
        howToApplyBtn: "अर्ज कसा करावा?",
        howItWorksTitle: "विमा सहाय्य कसे कार्य करते",
        howItWorksSub: "तुमच्या उपचाराचा खर्च आणि विमा परतावा सोप्या शब्दांत",
        howItWorksSteps: [
          { t: "१. सेवा शुल्क आधी भरा", d: "उपचार वेळेत सुरू होण्यासाठी संपूर्ण सेवा शुल्क आधी भरा. विम्यामुळे सेवा थांबत नाही." },
          { t: "२. पॉलिसी आणि कागदपत्रे जोडा", d: "तुमची आरोग्य विमा पॉलिसी नोंदवा आणि पॉलिसी कॉपी, कार्ड व प्रिस्क्रिप्शन अपलोड करा." },
          { t: "३. पडताळणी आणि क्लेम सादरीकरण", d: "VivoQuest टीम कागदपत्रे तपासते आणि विमा कंपनीकडे क्लेम पाठवायला मदत करते." },
          { t: "४. विमा कंपनीचा निर्णय", d: "विमा कंपनी स्वतंत्रपणे क्लेम तपासते. मंजुरी किंवा रक्कम यावर आमची हमी नसते." },
          { t: "५. सेटलमेंट आणि परतावा", d: "विमा रक्कम VivoQuest ला मिळाल्यावर पात्र परतावा तुम्हाला दिला जातो. थेट तुम्हाला मिळाल्यास दुहेरी परतावा दिला जात नाही." },
        ],
        howToApplyTitle: "विमा अर्ज कसा भरावा",
        howToApplySub: "फक्त ३ सोप्या पायऱ्यांमध्ये तुमची पॉलिसी नोंदवा",
        howToApplySteps: [
          { t: "पायरी १ — पॉलिसी माहिती भरा", d: "विमा कंपनीचे नाव, पॉलिसी नंबर, पॉलिसीधारकाचे नाव, प्रकार (वैयक्तिक/फॅमिली), सुरू व समाप्ती तारीख तयार ठेवा." },
          { t: "पायरी २ — कागदपत्रे अपलोड करा", d: "विमा कार्ड, पॉलिसी PDF/फोटो, डॉक्टरांचे प्रिस्क्रिप्शन किंवा डिस्चार्ज समरी (१० MB पर्यंत PDF/JPG/PNG)." },
          { t: "पायरी ३ — तपासा आणि संमती द्या", d: "सर्व माहिती पुन्हा तपासा, संमती बॉक्स निवडा आणि सबमिट करा." },
          { t: "त्यानंतर — क्लेम नोंदवा", d: "भरलेल्या सेवेसाठी 'Raise Insurance Claim' वर क्लिक करून क्लेम सुरू करा आणि स्टेटस ट्रॅक करा." },
        ],
        startBtn: "आता पॉलिसी जोडा",
        closeBtn: "बंद करा",
      };
    }
    if (lang === "hi") {
      return {
        howItWorksBtn: "यह कैसे काम करता है?",
        howToApplyBtn: "आवेदन कैसे करें?",
        howItWorksTitle: "बीमा सहायता कैसे काम करती है",
        howItWorksSub: "आसान शब्दों में भुगतान और बीमा रिफंड प्रक्रिया",
        howItWorksSteps: [
          { t: "1. पहले पूरा भुगतान करें", d: "आपकी स्वास्थ्य सेवा तुरंत शुरू हो सके, इसके लिए सेवा शुल्क का 100% भुगतान पहले करें।" },
          { t: "2. पॉलिसी और दस्तावेज़ जोड़ें", d: "अपनी बीमा पॉलिसी जोड़ें और बीमा कार्ड, पॉलिसी कॉपी व प्रिस्क्रिप्शन अपलोड करें।" },
          { t: "3. जांच और क्लेम सहायता", d: "VivoQuest टीम दस्तावेज़ जांचती है और बीमा कंपनी में क्लेम जमा करने में मदद करती है।" },
          { t: "4. बीमा कंपनी की समीक्षा", d: "बीमा कंपनी स्वतंत्र रूप से क्लेम की जांच और मंजूरी पर निर्णय लेती है।" },
          { t: "5. सेटलमेंट और रिफंड", d: "बीमा राशि VivoQuest को मिलने के बाद पात्र रिफंड आपको भेजा जाता है। यदि कंपनी सीधे आपको भुगतान करे, तो डुप्लीकेट रिफंड नहीं होगा।" },
        ],
        howToApplyTitle: "बीमा के लिए आवेदन कैसे करें",
        howToApplySub: "सिर्फ 3 आसान चरणों में आवेदन करें",
        howToApplySteps: [
          { t: "चरण 1 — पॉलिसी विवरण भरें", d: "बीमा कंपनी, पॉलिसी नंबर, पॉलिसीधारक का नाम, प्रकार, वैधता तिथियां और सम इंश्योर्ड तैयार रखें।" },
          { t: "चरण 2 — दस्तावेज़ अपलोड करें", d: "बीमा कार्ड, पॉलिसी PDF/फोटो, प्रिस्क्रिप्शन या डिस्चार्ज समरी (PDF/JPG/PNG, अधिकतम 10 MB)।" },
          { t: "चरण 3 — समीक्षा और सहमति", d: "सभी विवरण जांचें, सहमति बॉक्स चुनें और जमा करें।" },
          { t: "अगला कदम — क्लेम उठाएं", d: "भुगतान की गई सेवा के लिए 'Raise Insurance Claim' से क्लेम शुरू करें और स्थिति ट्रैक करें।" },
        ],
        startBtn: "पॉलिसी जोड़ें",
        closeBtn: "बंद करें",
      };
    }
    return {
      howItWorksBtn: "How It Works",
      howToApplyBtn: "How to Apply",
      howItWorksTitle: "How Insurance Assist Works",
      howItWorksSub: "Understand upfront payment, claims, and refunds in simple steps",
      howItWorksSteps: [
        { t: "1. Pay Upfront for Care", d: "Pay 100% of your healthcare fee upfront so your nurse visit or care never gets delayed." },
        { t: "2. Add Policy & Upload Documents", d: "Register your health insurance policy and upload your card, policy document, and prescription." },
        { t: "3. Verification & Claim Filing", d: "Our team verifies your documents and helps submit your reimbursement claim to the insurer." },
        { t: "4. Insurer Review & Decision", d: "Your insurance company reviews the claim independently and approves or rejects it. Approval is not guaranteed." },
        { t: "5. Settlement & Refund", d: "Once settlement funds are received by VivoQuest, the eligible refund is processed to you. Direct insurer payouts are not refunded twice." },
      ],
      howToApplyTitle: "How to Fill & Apply for Insurance",
      howToApplySub: "Follow 3 easy steps to register and raise a claim",
      howToApplySteps: [
        { t: "Step 1 — Keep Policy Details Ready", d: "Enter insurer name, policy number, policyholder name, policy type, start & expiry dates, and sum insured." },
        { t: "Step 2 — Upload Required Files", d: "Attach insurance card, policy PDF/photo, prescription, or discharge summary (PDF, JPG, or PNG up to 10 MB)." },
        { t: "Step 3 — Review & Give Consent", d: "Check all entered details carefully, tick the consent box, and submit your policy." },
        { t: "Next — Raise Your Claim", d: "Tap 'Raise Insurance Claim', pick your paid healthcare service, and track every stage live." },
      ],
      startBtn: "Start: Add Insurance Policy",
      closeBtn: "Close",
    };
  })();

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const res = await fetchInsuranceDashboard(token);
        setData(res);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load Insurance Assist");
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

  const menuItems: {
    key: string;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    onPress: () => void;
  }[] = [
    {
      key: "policies",
      title: getStr(lang, "insMyPolicies"),
      subtitle: getStr(lang, "insMyPoliciesSub"),
      icon: <FileText size={20} color={INS_COLORS.btnEnd} />,
      onPress: () => onNavigate("policies"),
    },
    {
      key: "add_policy",
      title: getStr(lang, "insAddPolicy"),
      subtitle: getStr(lang, "insAddPolicySub"),
      icon: <PlusCircle size={20} color={INS_COLORS.btnEnd} />,
      onPress: () => onNavigate("add_policy"),
    },
    {
      key: "raise_claim",
      title: getStr(lang, "insRaiseClaim"),
      subtitle: getStr(lang, "insRaiseClaimSub"),
      icon: <FilePlus2 size={20} color={INS_COLORS.btnEnd} />,
      onPress: () => onNavigate("create_claim"),
    },
    {
      key: "track_claims",
      title: getStr(lang, "insTrackClaims"),
      subtitle: getStr(lang, "insTrackClaimsSub"),
      icon: <Activity size={20} color={INS_COLORS.btnEnd} />,
      onPress: () => onNavigate("claims"),
    },
    {
      key: "payments_refunds",
      title: getStr(lang, "insPaymentsRefunds"),
      subtitle: getStr(lang, "insPaymentsRefundsSub"),
      icon: <Wallet size={20} color={INS_COLORS.btnEnd} />,
      onPress: () => onNavigate("payments_refunds"),
    },
    {
      key: "claim_history",
      title: getStr(lang, "insClaimHistory"),
      subtitle: getStr(lang, "insClaimHistorySub"),
      icon: <History size={20} color={INS_COLORS.btnEnd} />,
      onPress: () => onNavigate("claims"),
    },
    {
      key: "support",
      title: getStr(lang, "insSupport"),
      subtitle: getStr(lang, "insSupportSub"),
      icon: <Headphones size={20} color={INS_COLORS.btnEnd} />,
      onPress: onOpenSupport,
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
      <InsuranceHeader title={getStr(lang, "insDashboardTitle")} onBack={onBack} lang={lang} />
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => load(false)} />
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
        >
          {/* Full-width Purple/Indigo Hero Gradient (matches Home, Visits & More) */}
          <View
            onLayout={(e) => {
              const { width, height } = e.nativeEvent.layout;
              if (width !== heroSize.width || height !== heroSize.height) {
                setHeroSize({ width, height });
              }
            }}
            style={{
              borderBottomLeftRadius: 28,
              borderBottomRightRadius: 28,
              overflow: "hidden",
              paddingTop: 6,
              paddingBottom: 20,
              paddingHorizontal: 16,
              backgroundColor: INS_COLORS.heroStart,
              gap: 12,
            }}
          >
            {heroSize.width > 0 && heroSize.height > 0 ? (
              <Svg
                width={heroSize.width}
                height={heroSize.height}
                style={{ position: "absolute", top: 0, left: 0 }}
              >
                <Defs>
                  <LinearGradient id="insHeroGrad" x1="0.15" y1="0" x2="0.85" y2="1">
                    <Stop offset="0" stopColor={INS_COLORS.heroStart} />
                    <Stop offset="1" stopColor={INS_COLORS.heroEnd} />
                  </LinearGradient>
                </Defs>
                <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#insHeroGrad)" />
              </Svg>
            ) : null}

            {/* Intro Summary Card */}
            <View
              style={{
                backgroundColor: "rgba(255,255,255,0.14)",
                borderRadius: 22,
                padding: 16,
                gap: 12,
                borderWidth: 1,
                borderColor: "rgba(255,255,255,0.18)",
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: "rgba(255,255,255,0.22)",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ShieldCheck size={24} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16.5, fontWeight: "800", color: "#FFFFFF" }}>
                    {getStr(lang, "insDashboardTitle")}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: "rgba(255,255,255,0.92)", marginTop: 3, lineHeight: 17 }}>
                    {getStr(lang, "insIntroNotice")}
                  </Text>
                </View>
              </View>

              <View
                style={{
                  flexDirection: "row",
                  backgroundColor: "rgba(255,255,255,0.14)",
                  borderRadius: 14,
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                }}
              >
                <View style={{ flex: 1, alignItems: "center" }}>
                  <Text style={{ fontSize: 17, fontWeight: "800", color: "#FFFFFF" }}>
                    {data?.policy_count ?? 0}
                  </Text>
                  <Text style={{ fontSize: 11, color: "rgba(255,255,255,0.88)" }}>
                    {getStr(lang, "insPoliciesCountLabel")}
                  </Text>
                </View>
                <View style={{ flex: 1, alignItems: "center" }}>
                  <Text style={{ fontSize: 17, fontWeight: "800", color: "#FFFFFF" }}>
                    {data?.active_claim_count ?? 0}
                  </Text>
                  <Text style={{ fontSize: 11, color: "rgba(255,255,255,0.88)" }}>
                    {getStr(lang, "insActiveClaimsLabel")}
                  </Text>
                </View>
                <View style={{ flex: 1, alignItems: "center" }}>
                  <Text style={{ fontSize: 17, fontWeight: "800", color: "#FFFFFF" }}>
                    {formatInrFromPaise(data?.completed_refund_paise ?? 0)}
                  </Text>
                  <Text style={{ fontSize: 11, color: "rgba(255,255,255,0.88)" }}>
                    {getStr(lang, "insRefundedTotalLabel")}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <View style={{ padding: 16, gap: 12 }}>

          {/* Two Guide Buttons: How It Works & How to Apply */}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setGuideMode("how_it_works")}
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 7,
                backgroundColor: INS_COLORS.cardBg,
                borderRadius: 14,
                paddingVertical: 12,
                paddingHorizontal: 10,
                borderWidth: 1,
                borderColor: INS_COLORS.border,
              }}
            >
              <BookOpen size={17} color={INS_COLORS.btnEnd} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.btnEnd }} numberOfLines={1}>
                {guideContent.howItWorksBtn}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setGuideMode("how_to_apply")}
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 7,
                backgroundColor: INS_COLORS.lightPurple,
                borderRadius: 14,
                paddingVertical: 12,
                paddingHorizontal: 10,
                borderWidth: 1,
                borderColor: "#D4C6FF",
              }}
            >
              <ClipboardList size={17} color={INS_COLORS.heroStart} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.heroStart }} numberOfLines={1}>
                {guideContent.howToApplyBtn}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Open Additional Document Requests */}
          {(data?.open_document_requests || []).map((req) => (
            <View
              key={req.id}
              style={{
                backgroundColor: INS_COLORS.warnBg,
                borderRadius: 18,
                padding: 14,
                gap: 6,
              }}
            >
              <Text style={{ fontSize: 13.5, fontWeight: "800", color: INS_COLORS.warnText }}>
                {getStr(lang, "insDocRequestsTitle")} · {req.doc_type.replace(/_/g, " ")}
              </Text>
              <Text style={{ fontSize: 12.5, color: INS_COLORS.text }}>{req.instructions}</Text>
              <Text style={{ fontSize: 11, color: INS_COLORS.textSecondary }}>
                Requested: {req.created_at ? req.created_at.slice(0, 10) : "-"}
              </Text>
              <TouchableOpacity
                onPress={() => onNavigate(req.claim_id ? "claim_detail" : "policies", req.claim_id || undefined)}
                style={{
                  backgroundColor: INS_COLORS.btnEnd,
                  borderRadius: 12,
                  paddingVertical: 9,
                  alignItems: "center",
                  marginTop: 4,
                }}
              >
                <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 12.5 }}>
                  {getStr(lang, "insResubmitAction")}
                </Text>
              </TouchableOpacity>
            </View>
          ))}

          {/* Compact Action Rows */}
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.key}
              accessibilityRole="button"
              onPress={item.onPress}
              style={{
                backgroundColor: INS_COLORS.cardBg,
                borderRadius: 18,
                padding: 14,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                borderWidth: 1,
                borderColor: INS_COLORS.border,
              }}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  backgroundColor: INS_COLORS.lightPurple,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {item.icon}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: INS_COLORS.text }}>
                  {item.title}
                </Text>
                <Text style={{ fontSize: 12, color: INS_COLORS.textSecondary, marginTop: 2 }}>
                  {item.subtitle}
                </Text>
              </View>
              <ChevronRight size={18} color={INS_COLORS.textSecondary} />
            </TouchableOpacity>
          ))}
          </View>
        </ScrollView>
      )}

      {/* Simple Step-by-Step Guide Modal */}
      <Modal
        visible={guideMode !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setGuideMode(null)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(30,21,64,0.5)", justifyContent: "flex-end" }}>
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              maxHeight: "82%",
              paddingTop: 18,
              paddingHorizontal: 18,
              paddingBottom: 24,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 18, fontWeight: "800", color: INS_COLORS.text }}>
                  {guideMode === "how_it_works" ? guideContent.howItWorksTitle : guideContent.howToApplyTitle}
                </Text>
                <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary, marginTop: 2 }}>
                  {guideMode === "how_it_works" ? guideContent.howItWorksSub : guideContent.howToApplySub}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={guideContent.closeBtn}
                onPress={() => setGuideMode(null)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  backgroundColor: INS_COLORS.lightPurple,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <X size={18} color={INS_COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ marginBottom: 14 }} showsVerticalScrollIndicator={false}>
              <View style={{ gap: 10 }}>
                {(guideMode === "how_it_works" ? guideContent.howItWorksSteps : guideContent.howToApplySteps).map(
                  (step, idx) => (
                    <View
                      key={idx}
                      style={{
                        backgroundColor: INS_COLORS.pageBg,
                        borderRadius: 14,
                        padding: 13,
                        borderWidth: 1,
                        borderColor: INS_COLORS.border,
                      }}
                    >
                      <Text style={{ fontSize: 13.5, fontWeight: "700", color: INS_COLORS.heroStart }}>
                        {step.t}
                      </Text>
                      <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary, marginTop: 4, lineHeight: 18 }}>
                        {step.d}
                      </Text>
                    </View>
                  )
                )}
              </View>
            </ScrollView>

            <View style={{ flexDirection: "row", gap: 10 }}>
              {guideMode === "how_to_apply" ? (
                <TouchableOpacity
                  onPress={() => {
                    setGuideMode(null);
                    onNavigate("add_policy");
                  }}
                  style={{
                    flex: 1,
                    backgroundColor: INS_COLORS.btnEnd,
                    borderRadius: 14,
                    paddingVertical: 13,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                    {guideContent.startBtn}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={() => setGuideMode("how_to_apply")}
                  style={{
                    flex: 1,
                    backgroundColor: INS_COLORS.btnEnd,
                    borderRadius: 14,
                    paddingVertical: 13,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                    {guideContent.howToApplyBtn}
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => setGuideMode(null)}
                style={{
                  backgroundColor: INS_COLORS.lightPurple,
                  borderRadius: 14,
                  paddingVertical: 13,
                  paddingHorizontal: 18,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: INS_COLORS.text, fontSize: 14, fontWeight: "700" }}>
                  {guideContent.closeBtn}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
