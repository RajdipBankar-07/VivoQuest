export type AppLang = "en" | "hi" | "mr";

export type TranslationDict = {
  chip: string;
  goodMorning: string;
  goodAfternoon: string;
  goodEvening: string;
  todaysCare: string;
  nextVisit: string;
  lastVisit: string;
  quickActions: string;
  careTeam: string;
  healthAlerts: string;
  latestReport: string;
  allDoneToday: string;
  markTaken: string;
  message: string;
  reports: string;
  myPlan: string;
  visits: string;
  family: string;
  alerts: string;
  tileLastVisit: string;
  tileFeeling: string;
  tileWeekMeds: string;
  tileExtraCare: string;
  doneToday: string;
  tellUs: string;
  inNormalRange: string;
  needsReview: string;
  viewFullReport: string;
  downloadPdf: string;
  noDiagnosisDisclaimer: string;
  moodGood: string;
  moodOkay: string;
  moodNotWell: string;
  tellUsHowYouFeel: string;
  saveCheckin: string;
  pastCheckins: string;
  listening: string;
  stopVoice: string;
  speakNote: string;
  messageNurse: string;
  sendToAdmin: string;
  yourRequests: string;
  adminWillConfirm: string;
  cancelRequest: string;
  sharedWithCareTeam: string;
  tomorrow: string;
  in3Days: string;
  pickDate: string;
  notice1Day: string;
  asNeeded: string;
  noData: string;
  availableFrom: string;
  upcoming: string;
  noActiveCare: string;
  openReports: string;
  reportsWhenComplete: string;
  deleteReport: string;
  deleteReportConfirm: string;
  settingsTitle: string;
  profileSection: string;
  languageSection: string;
  textSizeSection: string;
  privacySection: string;
  textDefault: string;
  textLarge: string;
  textExtraLarge: string;
  save: string;
  cancel: string;
  edit: string;
  appLock: string;
  urgentAlertsAlwaysOn: string;
  savedToast: string;
  nurseUnavailableSlot: string;
  suggestedFreeTimes: string;
  homeLocation: string;
  useCurrentLocation: string;
  locationPermissionTitle: string;
  locationPermissionBody: string;
  homePinLabel: string;
  saveHomePin: string;
  homePinSaved: string;
  shareLocationWithNurse: string;
  shareLiveLocationToggle: string;
  locationConsentNote: string;
  stopSharingLocation: string;
  locationSharedPin: string;
  locationSharingLiveActive: string;
  shareLocation: string;
  openInMaps: string;
  arrangingNurseBanner: string;
  yourNurseForVisit: string;
  nurseAskedToMove: string;
  logoutTitle: string;
  logoutConfirmTitle: string;
  logoutConfirmBody: string;
  logoutPendingWarning: string;
  nurseArrivedAt: string;
  visitFinishedAt: string;
  extraTestsTitle: string;
  extraItemsUsedTitle: string;
  planSegMedicines: string;
  planSegHealth: string;
  planSegPlan: string;
  approvedByDr: string;
  doneTodayProgress: string;
  fullPrescribedList: string;
  nutritionExerciseTitle: string;
  followUpTitle: string;
  inDays: string;
  inOneDay: string;
  todayLabel: string;
  daysAgo: string;
  readingsNeedAttention: string;
  oneReadingNeedsAttention: string;
  slotDaily: string;
  slotWhenNeeded: string;
  metricBp: string;
  metricSugar: string;
  metricSpo2: string;
  metricPulse: string;
  metricTemp: string;
  metricWeight: string;
  range7d: string;
  range30d: string;
  rangeAll: string;
  sinceLastVisit: string;
  noChangeSinceLast: string;
  normalRangeLabel: string;
  reviewLabel: string;
  recentReadings: string;
  moreReadingsNeeded: string;
  readingsInRange: string;
  systolicLabel: string;
  diastolicLabel: string;
  recordedNotInterpreted: string;
  needsReviewLabel: string;
  awaitingResultLabel: string;
  pastReports: string;
  pastReportsEmptyDesc: string;
  careTeamMessages: string;
  storeLabel: string;
  menuTipText: string;
  gotIt: string;
  moreOptionsLabel: string;
  familyManagementTitle: string;
  familyManagementSub: string;
  settingsSub: string;
  privacyAndMyDataTitle: string;
  privacyAndMyDataSub: string;
  helpAndAboutTitle: string;
  helpAndAboutSub: string;
  privacyWhoCanSeeText: string;
  helpEmergencyDisclaimer: string;
  appVersionLabel: string;
  storeExternalDisclaimer: string;
  plusMoreAlerts: string;
  viewVisitReport: string;
  treatingDoctorLabel: string;
  extraChargesChip: string;
  chargesAndPaymentsTitle: string;
  chargesAndPaymentsSub: string;
  chargesNoPaymentsHere: string;
  askAboutThisCharge: string;
  updatedByVivoQuest: string;
  statusOpen: string;
  statusSettled: string;
  noChargesTitle: string;
  noChargesDesc: string;
  currentPeriodTab: string;
  historyTab: string;
  contactSupport: string;
  topicGeneral: string;
  topicCharge: string;
  topicVisit: string;
  topicOther: string;
  noSupportThreads: string;
  noSupportThreadsDesc: string;
  startSupportMessage: string;
  canViewChargesLabel: string;
  noChargesEmptyDesc: string;
  statusPendingConfirmation: string;
  statusConfirmed: string;
  statusWithdrawn: string;
  extraChargesNotedChip: string;
  disclaimerNoDiagnose: string;
  woundPhotosTitle: string;
  previousLabel: string;
  latestLabel: string;
  tileInsurance: string;
  tileInsuranceSub: string;
  moreInsuranceTitle: string;
  moreInsuranceSub: string;
  insDashboardTitle: string;
  insIntroNotice: string;
  insPoliciesCountLabel: string;
  insActiveClaimsLabel: string;
  insRefundedTotalLabel: string;
  insMyPolicies: string;
  insMyPoliciesSub: string;
  insAddPolicy: string;
  insAddPolicySub: string;
  insRaiseClaim: string;
  insRaiseClaimSub: string;
  insTrackClaims: string;
  insTrackClaimsSub: string;
  insPaymentsRefunds: string;
  insPaymentsRefundsSub: string;
  insClaimHistory: string;
  insClaimHistorySub: string;
  insSupport: string;
  insSupportSub: string;
  insStepDetails: string;
  insStepDocuments: string;
  insStepReview: string;
  insCompanyLabel: string;
  insPolicyNumberLabel: string;
  insPolicyholderLabel: string;
  insPolicyTypeLabel: string;
  insIndividual: string;
  insFamilyFloater: string;
  insRelationshipLabel: string;
  insSumInsuredLabel: string;
  insStartDateLabel: string;
  insExpiryDateLabel: string;
  insNextDocuments: string;
  insNextReview: string;
  insSubmitPolicy: string;
  insConsentLabel: string;
  insConsentRequiredErr: string;
  insPolicyValidationErr: string;
  insPolicySavedMsg: string;
  insNoPoliciesTitle: string;
  insNoPoliciesDesc: string;
  insNoClaimsTitle: string;
  insNoClaimsDesc: string;
  insUploadDoc: string;
  insReuseDoc: string;
  insMaxFileNote: string;
  insDocTypeCard: string;
  insDocTypePolicy: string;
  insDocTypeIdentity: string;
  insDocTypePrescription: string;
  insDocTypeDischarge: string;
  insDocTypeOther: string;
  insSelectPolicyLabel: string;
  insSelectPaymentLabel: string;
  insRequestedAmountLabel: string;
  insSubmitClaimBtn: string;
  insNoEligiblePayments: string;
  insTrackDocLabel: string;
  insTrackClaimLabel: string;
  insTrackSettlementLabel: string;
  insTrackRefundLabel: string;
  insTimelineTitle: string;
  insTotalFeeLabel: string;
  insOriginalPaidLabel: string;
  insApprovedLabel: string;
  insSettlementReceivedLabel: string;
  insCancellationRefundLabel: string;
  insInsuranceRefundLabel: string;
  insOutOfPocketLabel: string;
  insDirectToPatientNote: string;
  insRefundRefLabel: string;
  insRetryBtn: string;
  insBackBtn: string;
  insChoosePdfDoc: string;
  insChooseGallery: string;
  insTakePhoto: string;
  insReplaceDoc: string;
  insRemoveDoc: string;
  insViewDoc: string;
  insRetryUpload: string;
  insDocRequestsTitle: string;
  insResubmitAction: string;
  insWithdrawConsent: string;
  insConsentWithdrawnLabel: string;
  insConsentDisclosure: string;
  insDocTypeClaimForm: string;
  insDocTypeMedReport: string;
  insDocTypeInvoice: string;
  insDocTypeReceipt: string;
  insDocTypeVisitReport: string;
  insDocTypeSupporting: string;
  insServiceCategoryLabel: string;
  insRemainingClaimableLabel: string;
  insExternalRefLabel: string;
  insQueryTitle: string;
  insWithdrawClaimBtn: string;
  insWithdrawReasonPlaceholder: string;
  insApprovalNotPaidNote: string;
  insClaimSubmittedTitle: string;
  insStatusAwaitingSettlement: string;
  insStatusSettlementVerifying: string;
  insStatusRefundEligible: string;
  insStatusRefundProcessing: string;
  insStatusRefundProcessed: string;
  insStatusRefundReview: string;
};

const EN: TranslationDict = {
  chip: "EN",
  goodMorning: "Good morning",
  goodAfternoon: "Good afternoon",
  goodEvening: "Good evening",
  todaysCare: "Today's Care",
  nextVisit: "Next Nurse Visit",
  lastVisit: "Last Visit",
  quickActions: "Quick Actions",
  careTeam: "Care Team",
  healthAlerts: "Health Alerts",
  latestReport: "Latest visit report",
  allDoneToday: "100% Completed today",
  markTaken: "Mark Taken",
  message: "Message",
  reports: "Reports",
  myPlan: "Care Plan",
  visits: "Visits",
  family: "Family",
  alerts: "Alerts",
  tileLastVisit: "Last Visit",
  tileFeeling: "How are you feeling",
  tileWeekMeds: "This Week's Medicines",
  tileExtraCare: "Need Extra Care",
  doneToday: "Done today",
  tellUs: "Tell us",
  inNormalRange: "In normal range",
  needsReview: "Needs review",
  viewFullReport: "View full report",
  downloadPdf: "Download PDF",
  noDiagnosisDisclaimer: "VivoQuest does not diagnose conditions.",
  moodGood: "Good",
  moodOkay: "Okay",
  moodNotWell: "Not well",
  tellUsHowYouFeel: "Tell us how you feel",
  saveCheckin: "Save check-in",
  pastCheckins: "Past check-ins",
  listening: "Listening...",
  stopVoice: "Stop",
  speakNote: "Speak",
  messageNurse: "Message nurse",
  sendToAdmin: "Send request",
  yourRequests: "Your requests",
  adminWillConfirm: "We will confirm availability and assign a nurse.",
  cancelRequest: "Cancel request",
  sharedWithCareTeam: "Your words are shared with your care team.",
  tomorrow: "Tomorrow",
  in3Days: "In 3 days",
  pickDate: "Pick a date",
  notice1Day: "Requests need at least 1 day's notice.",
  asNeeded: "As needed",
  noData: "No data",
  availableFrom: "Available from",
  upcoming: "Upcoming",
  noActiveCare: "No active care right now. Your past reports are in Reports.",
  openReports: "Open Reports",
  reportsWhenComplete: "Reports appear here when all visits in a care period are complete.",
  deleteReport: "Delete",
  deleteReportConfirm: "Remove this report from your app? Your care provider keeps a copy.",
  settingsTitle: "Settings",
  profileSection: "Profile",
  languageSection: "Language",
  textSizeSection: "Text size",
  privacySection: "Privacy and security",
  textDefault: "Default",
  textLarge: "Large",
  textExtraLarge: "Extra large",
  save: "Save",
  cancel: "Cancel",
  edit: "Edit",
  appLock: "App lock (Fingerprint / Face)",
  urgentAlertsAlwaysOn: "Always on",
  savedToast: "Saved",
  nurseUnavailableSlot: "This nurse isn't available at that time. Please choose another time.",
  suggestedFreeTimes: "Suggested free times",
  homeLocation: "Home location",
  useCurrentLocation: "Use my current location",
  locationPermissionTitle: "Location access needed",
  locationPermissionBody: "VivoQuest uses your location only so your assigned nurse can find your home for scheduled visits.",
  homePinLabel: "Pin label (e.g. Home, Gate 2)",
  saveHomePin: "Save home location",
  homePinSaved: "Home location saved",
  shareLocationWithNurse: "Share my location with the nurse",
  shareLiveLocationToggle: "Share live location until the visit ends",
  locationConsentNote: "Only {name} can see it, only for this visit. It stops automatically.",
  stopSharingLocation: "Stop sharing",
  locationSharedPin: "Location pin shared for this visit.",
  locationSharingLiveActive: "Sharing live location while app is open.",
  shareLocation: "Share location",
  openInMaps: "Open in Maps",
  arrangingNurseBanner: "We are arranging a nurse for {date}. We will update you soon.",
  yourNurseForVisit: "Your nurse for this visit: {name}",
  nurseAskedToMove: "Your nurse asked to move this visit",
  logoutTitle: "Log out",
  logoutConfirmTitle: "Log out of VivoQuest?",
  logoutConfirmBody: "You will need to sign in again to access your care portal.",
  logoutPendingWarning: "You have unsent check-ins or medicine ticks on this device. If you log out now they may be lost.",
  nurseArrivedAt: "Nurse arrived {time}",
  visitFinishedAt: "Visit finished {time}",
  extraTestsTitle: "Extra tests",
  extraItemsUsedTitle: "Extra items used",
  planSegMedicines: "Medicines",
  planSegHealth: "Health",
  planSegPlan: "Plan",
  approvedByDr: "Approved by {name}",
  doneTodayProgress: "{done} of {total} done today",
  fullPrescribedList: "Full prescribed medicine list ({count})",
  nutritionExerciseTitle: "Nutrition, exercise & instructions",
  followUpTitle: "Follow-up",
  inDays: "in {count} days",
  inOneDay: "tomorrow",
  todayLabel: "today",
  daysAgo: "{count} days ago",
  readingsNeedAttention: "{count} readings need attention. View alerts",
  oneReadingNeedsAttention: "1 reading needs attention. View alerts",
  slotDaily: "Daily",
  slotWhenNeeded: "When needed",
  metricBp: "BP",
  metricSugar: "Sugar",
  metricSpo2: "SpO2",
  metricPulse: "Pulse",
  metricTemp: "Temperature",
  metricWeight: "Weight",
  range7d: "7 days",
  range30d: "30 days",
  rangeAll: "All",
  sinceLastVisit: "since last visit",
  noChangeSinceLast: "No change since last visit",
  normalRangeLabel: "Normal range {min}–{max}",
  reviewLabel: "Review",
  recentReadings: "Recent readings",
  moreReadingsNeeded: "More readings are needed to show a trend.",
  readingsInRange: "{count} readings",
  systolicLabel: "Systolic",
  diastolicLabel: "Diastolic",
  recordedNotInterpreted: "Recorded, not interpreted",
  needsReviewLabel: "Needs review",
  awaitingResultLabel: "Awaiting result",
  disclaimerNoDiagnose: "VivoQuest does not diagnose conditions.",
  woundPhotosTitle: "Wound photos",
  pastReports: "Past reports",
  pastReportsEmptyDesc: "Reports of finished care periods appear here. Your latest report is on the Visits tab.",
  careTeamMessages: "Care Team Messages",
  storeLabel: "VivoQuest Store",
  menuTipText: "More options are here: messages, alerts, past reports and support.",
  gotIt: "Got it",
  moreOptionsLabel: "More options",
  familyManagementTitle: "Family Management",
  familyManagementSub: "Invite family & manage read-only permissions",
  settingsSub: "Language, text size, app lock & account",
  privacyAndMyDataTitle: "Privacy and my data",
  privacyAndMyDataSub: "Who can see your data & deletion requests",
  helpAndAboutTitle: "Help and about",
  helpAndAboutSub: "App version & emergency guidance",
  privacyWhoCanSeeText: "Only your treating doctor, your assigned care nurses (or an accepted cover nurse for a single visit), authorized VivoQuest coordinators, and family members you invite can view your care records.",
  helpEmergencyDisclaimer: "In an emergency contact your hospital or local emergency services directly. VivoQuest does not diagnose conditions.",
  appVersionLabel: "App version",
  storeExternalDisclaimer: "You will go to the seller's website. VivoQuest does not process payments.",
  plusMoreAlerts: "+{count} more",
  viewVisitReport: "View visit report",
  treatingDoctorLabel: "Treating doctor",
  extraChargesChip: "Extra charges Rs {amount}",
  chargesAndPaymentsTitle: "Charges and payments",
  chargesAndPaymentsSub: "Extra items, visit totals & status",
  chargesNoPaymentsHere: "VivoQuest does not process payments here.",
  askAboutThisCharge: "Ask about this charge",
  updatedByVivoQuest: "Updated by VivoQuest",
  statusOpen: "Open",
  statusSettled: "Settled",
  noChargesTitle: "No extra charges",
  noChargesDesc: "Approved extra items for your visits will appear here.",
  currentPeriodTab: "Current",
  historyTab: "History",
  contactSupport: "Contact support",
  topicGeneral: "General",
  topicCharge: "Charge",
  topicVisit: "Visit",
  topicOther: "Other",
  noSupportThreads: "No support messages yet",
  noSupportThreadsDesc: "Send a message to the VivoQuest support team below.",
  startSupportMessage: "New message to support",
  canViewChargesLabel: "Can view charges",
  noChargesEmptyDesc: "No extra charges so far. If your nurse adds extra items or tests during a visit, you will see them here.",
  statusPendingConfirmation: "Pending confirmation",
  statusConfirmed: "Confirmed",
  statusWithdrawn: "Withdrawn",
  extraChargesNotedChip: "Extra charges noted",
  previousLabel: "Previous",
  latestLabel: "Latest",
  tileInsurance: "Insurance Assist",
  tileInsuranceSub: "Claim & Refund",
  moreInsuranceTitle: "Insurance Assist",
  moreInsuranceSub: "Manage insurance, claims & refunds",
  insDashboardTitle: "Insurance Assist",
  insIntroNotice: "Pay your healthcare fee upfront. VivoQuest helps you with insurance claims and eligible reimbursements.",
  insPoliciesCountLabel: "Policies",
  insActiveClaimsLabel: "Active Claims",
  insRefundedTotalLabel: "Refunded",
  insMyPolicies: "My Insurance Policies",
  insMyPoliciesSub: "View registered policies & verification status",
  insAddPolicy: "Add Insurance Policy",
  insAddPolicySub: "3-step policy & document registration",
  insRaiseClaim: "Raise Insurance Claim",
  insRaiseClaimSub: "Submit claim for paid care services",
  insTrackClaims: "Track Claim Status",
  insTrackClaimsSub: "View 4-stage verification, settlement & refund",
  insPaymentsRefunds: "Payments & Refunds",
  insPaymentsRefundsSub: "Upfront payments, settlements & refund refs",
  insClaimHistory: "Claim History",
  insClaimHistorySub: "All submitted & past insurance claims",
  insSupport: "Insurance Support",
  insSupportSub: "Get help from our care team",
  insStepDetails: "Details",
  insStepDocuments: "Documents",
  insStepReview: "Review",
  insCompanyLabel: "Insurance Company *",
  insPolicyNumberLabel: "Policy Number *",
  insPolicyholderLabel: "Policyholder Name *",
  insPolicyTypeLabel: "Policy Type",
  insIndividual: "Individual",
  insFamilyFloater: "Family Floater",
  insRelationshipLabel: "Relationship with Patient *",
  insSumInsuredLabel: "Sum Insured (INR)",
  insStartDateLabel: "Policy Start Date (YYYY-MM-DD) *",
  insExpiryDateLabel: "Policy Valid Till (YYYY-MM-DD) *",
  insNextDocuments: "Next: Upload Documents",
  insNextReview: "Next: Review & Consent",
  insSubmitPolicy: "Submit for Verification",
  insConsentLabel: "I authorize VivoQuest to assist with insurance claim submission and share authorized documents with my insurer/TPA.",
  insConsentRequiredErr: "Please accept the consent declaration before submitting.",
  insPolicyValidationErr: "Please fill all required policy fields and ensure expiry date is on or after start date.",
  insPolicySavedMsg: "Insurance policy registered for verification.",
  insNoPoliciesTitle: "No insurance policies yet",
  insNoPoliciesDesc: "Add your health insurance policy to raise reimbursement claims.",
  insNoClaimsTitle: "No insurance claims yet",
  insNoClaimsDesc: "Raise a claim after paying for your homecare or extra care service.",
  insUploadDoc: "Upload File",
  insReuseDoc: "Reuse Existing Clinical Document",
  insMaxFileNote: "PDF, JPEG or PNG · Max 10 MB per file",
  insDocTypeCard: "Insurance Card",
  insDocTypePolicy: "Policy Document (PDF)",
  insDocTypeIdentity: "Identity Document",
  insDocTypePrescription: "Prescription",
  insDocTypeDischarge: "Discharge Summary",
  insDocTypeOther: "Other Insurer Document",
  insSelectPolicyLabel: "Select Insurance Policy",
  insSelectPaymentLabel: "Select Paid Healthcare Service",
  insRequestedAmountLabel: "Requested Claim Amount (INR)",
  insSubmitClaimBtn: "Submit Insurance Claim",
  insNoEligiblePayments: "No paid services available for a new claim.",
  insTrackDocLabel: "Document Verification",
  insTrackClaimLabel: "Insurance Claim",
  insTrackSettlementLabel: "Insurance Settlement",
  insTrackRefundLabel: "Patient Refund",
  insTimelineTitle: "Status Timeline",
  insTotalFeeLabel: "Total Fee",
  insOriginalPaidLabel: "Original Paid",
  insApprovedLabel: "Approved",
  insSettlementReceivedLabel: "Settlement Received",
  insCancellationRefundLabel: "Cancellation Refund",
  insInsuranceRefundLabel: "Insurance Refund",
  insOutOfPocketLabel: "Final Out-of-Pocket",
  insDirectToPatientNote: "Insurer paid you directly. No duplicate VivoQuest refund applies.",
  insRefundRefLabel: "Refund Ref",
  insRetryBtn: "Retry",
  insBackBtn: "Back",
  insChoosePdfDoc: "Choose PDF or Document",
  insChooseGallery: "Choose from Gallery",
  insTakePhoto: "Take Photo",
  insReplaceDoc: "Replace",
  insRemoveDoc: "Remove",
  insViewDoc: "View",
  insRetryUpload: "Retry Upload",
  insDocRequestsTitle: "Additional Documents Required",
  insResubmitAction: "Upload & Resubmit",
  insWithdrawConsent: "Withdraw Consent",
  insConsentWithdrawnLabel: "Consent Withdrawn",
  insConsentDisclosure: "1. VivoQuest provides insurance claim assistance only.\n2. You pay 100% of healthcare fees upfront.\n3. Claim approval depends on your insurer and policy terms.\n4. Document verification does not guarantee claim approval.\n5. Authorized medical & insurance documents may be shared with your insurer/TPA.\n6. Refunds apply only after eligible settlement is received by VivoQuest.\n7. If your insurer pays you directly, no duplicate VivoQuest refund applies.",
  insDocTypeClaimForm: "Claim Form",
  insDocTypeMedReport: "Medical Report",
  insDocTypeInvoice: "Service Invoice",
  insDocTypeReceipt: "Payment Receipt",
  insDocTypeVisitReport: "Visit Report",
  insDocTypeSupporting: "Supporting Medical",
  insServiceCategoryLabel: "Healthcare Service Category",
  insRemainingClaimableLabel: "Remaining Claimable Balance",
  insExternalRefLabel: "Insurer Reference",
  insQueryTitle: "Insurer Query",
  insWithdrawClaimBtn: "Withdraw Claim",
  insWithdrawReasonPlaceholder: "Reason for withdrawing this claim...",
  insApprovalNotPaidNote: "Approved amount is not a received payout yet. Refunds apply only after settlement is received by VivoQuest.",
  insClaimSubmittedTitle: "Claim Submitted to VivoQuest",
  insStatusAwaitingSettlement: "Awaiting insurance settlement",
  insStatusSettlementVerifying: "Settlement received and under verification",
  insStatusRefundEligible: "Refund eligible and awaiting processing",
  insStatusRefundProcessing: "Refund processing",
  insStatusRefundProcessed: "Refund processed by payment gateway",
  insStatusRefundReview: "Refund requires review",
};

const HI: TranslationDict = {
  chip: "हिं",
  goodMorning: "सुप्रभात",
  goodAfternoon: "शुभ दोपहर",
  goodEvening: "शुभ संध्या",
  todaysCare: "आज की देखभाल",
  nextVisit: "अगली नर्स भेंट",
  lastVisit: "पिछली भेंट",
  quickActions: "त्वरित सेवाएं",
  careTeam: "देखभाल टीम",
  healthAlerts: "स्वास्थ्य सूचनाएं",
  latestReport: "नवीनतम विज़िट रिपोर्ट",
  allDoneToday: "आज के सभी कार्य १००% पूर्ण",
  markTaken: "लिया गया",
  message: "संदेश",
  reports: "रिपोर्ट्स",
  myPlan: "देखभाल योजना",
  visits: "भेंट",
  family: "परिवार",
  alerts: "सूचनाएं",
  tileLastVisit: "पिछली भेंट",
  tileFeeling: "आप कैसा महसूस कर रहे हैं",
  tileWeekMeds: "इस सप्ताह की दवाइयां",
  tileExtraCare: "अतिरिक्त देखभाल",
  doneToday: "आज पूर्ण",
  tellUs: "हमें बताएं",
  inNormalRange: "सामान्य सीमा में",
  needsReview: "समीक्षा आवश्यक",
  viewFullReport: "पूरी रिपोर्ट देखें",
  downloadPdf: "PDF डाउनलोड करें",
  noDiagnosisDisclaimer: "VivoQuest किसी भी बीमारी का निदान नहीं करता है।",
  moodGood: "अच्छा",
  moodOkay: "ठीक",
  moodNotWell: "तबीयत ठीक नहीं",
  tellUsHowYouFeel: "बताएं आप कैसा महसूस कर रहे हैं",
  saveCheckin: "चेक-इन सहेजें",
  pastCheckins: "पिछले चेक-इन",
  listening: "सुन रहे हैं...",
  stopVoice: "रोकें",
  speakNote: "बोलें",
  messageNurse: "नर्स को संदेश भेजें",
  sendToAdmin: "एडमिन को अनुरोध भेजें",
  yourRequests: "आपके अनुरोध",
  adminWillConfirm: "एडमिन उपलब्धता की पुष्टि करेंगे और नर्स नियुक्त करेंगे।",
  cancelRequest: "अनुरोध रद्द करें",
  sharedWithCareTeam: "आपके शब्द आपकी देखभाल टीम के साथ साझा किए जाते हैं।",
  tomorrow: "कल",
  in3Days: "३ दिनों में",
  pickDate: "तारीख चुनें",
  notice1Day: "अनुरोध के लिए कम से कम १ दिन पहले सूचना आवश्यक है।",
  asNeeded: "आवश्यकतानुसार",
  noData: "डेटा नहीं",
  availableFrom: "से उपलब्ध",
  upcoming: "आगामी",
  noActiveCare: "अभी कोई सक्रिय देखभाल नहीं है। आपकी पिछली रिपोर्ट्स रिपोर्ट्स में हैं।",
  openReports: "रिपोर्ट्स खोलें",
  reportsWhenComplete: "देखभाल अवधि की सभी भेंट पूरी होने पर रिपोर्ट यहां दिखेंगी।",
  deleteReport: "हटाएं",
  deleteReportConfirm: "अपने ऐप से यह रिपोर्ट हटाएं? आपके देखभाल प्रदाता के पास एक प्रति रहेगी।",
  settingsTitle: "सेटिंग्स",
  profileSection: "प्रोफ़ाइल",
  languageSection: "भाषा",
  textSizeSection: "टेक्स्ट का आकार",
  privacySection: "गोपनीयता और सुरक्षा",
  textDefault: "सामान्य",
  textLarge: "बड़ा",
  textExtraLarge: "अत्यंत बड़ा",
  save: "सहेजें",
  cancel: "रद्द करें",
  edit: "संपादित करें",
  appLock: "ऐप लॉक (फिंगरप्रिंट / फेस)",
  urgentAlertsAlwaysOn: "हमेशा चालू",
  savedToast: "सहेजा गया",
  nurseUnavailableSlot: "नर्स इस समय उपलब्ध नहीं हैं। कृपया कोई अन्य समय चुनें।",
  suggestedFreeTimes: "सुझाए गए खाली समय",
  homeLocation: "घर का स्थान",
  useCurrentLocation: "मेरा वर्तमान स्थान उपयोग करें",
  locationPermissionTitle: "स्थान अनुमति आवश्यक",
  locationPermissionBody: "VivoQuest आपके स्थान का उपयोग केवल इसलिए करता है ताकि आपकी निर्धारित विज़िट के लिए नर्स आपका घर ढूंढ सकें।",
  homePinLabel: "पिन लेबल (जैसे घर, गेट 2)",
  saveHomePin: "घर का स्थान सहेजें",
  homePinSaved: "घर का स्थान सहेजा गया",
  shareLocationWithNurse: "नर्स के साथ मेरा स्थान साझा करें",
  shareLiveLocationToggle: "विज़िट समाप्त होने तक लाइव स्थान साझा करें",
  locationConsentNote: "केवल {name} इसे देख सकती हैं, केवल इस विज़िट के लिए। यह अपने आप बंद हो जाता है।",
  stopSharingLocation: "साझा करना बंद करें",
  locationSharedPin: "इस विज़िट के लिए स्थान पिन साझा किया गया।",
  locationSharingLiveActive: "ऐप खुले रहने तक लाइव स्थान साझा हो रहा है।",
  shareLocation: "स्थान साझा करें",
  openInMaps: "मैप्स में खोलें",
  arrangingNurseBanner: "हम {date} की विज़िट के लिए नर्स की व्यवस्था कर रहे हैं। हम आपको जल्द ही सूचित करेंगे।",
  yourNurseForVisit: "इस विज़िट के लिए आपकी नर्स: {name}",
  nurseAskedToMove: "आपकी नर्स ने इस विज़िट का समय बदलने का अनुरोध किया है",
  logoutTitle: "लॉग आउट",
  logoutConfirmTitle: "VivoQuest से लॉग आउट करें?",
  logoutConfirmBody: "अपने केयर पोर्टल तक पहुँचने के लिए आपको फिर से साइन इन करना होगा।",
  logoutPendingWarning: "इस डिवाइस पर बिना भेजे गए चेक-इन या दवा के निशान हैं। अभी लॉग आउट करने पर वे खो सकते हैं।",
  nurseArrivedAt: "नर्स {time} बजे पहुँचीं",
  visitFinishedAt: "विज़िट {time} बजे समाप्त",
  extraTestsTitle: "अतिरिक्त जांच",
  extraItemsUsedTitle: "उपयोग की गई अतिरिक्त सामग्री",
  planSegMedicines: "दवाइयाँ",
  planSegHealth: "स्वास्थ्य",
  planSegPlan: "योजना",
  approvedByDr: "{name} द्वारा स्वीकृत",
  doneTodayProgress: "आज {total} में से {done} पूर्ण",
  fullPrescribedList: "पूरी निर्धारित दवा सूची ({count})",
  nutritionExerciseTitle: "पोषण, व्यायाम और निर्देश",
  followUpTitle: "फॉलो-अप",
  inDays: "{count} दिनों में",
  inOneDay: "कल",
  todayLabel: "आज",
  daysAgo: "{count} दिन पहले",
  readingsNeedAttention: "{count} रीडिंग पर ध्यान देने की आवश्यकता है। अलर्ट देखें",
  oneReadingNeedsAttention: "1 रीडिंग पर ध्यान देने की आवश्यकता है। अलर्ट देखें",
  slotDaily: "दैनिक",
  slotWhenNeeded: "आवश्यकता होने पर",
  metricBp: "बीपी",
  metricSugar: "शुगर",
  metricSpo2: "SpO2",
  metricPulse: "पल्स",
  metricTemp: "तापमान",
  metricWeight: "वज़न",
  range7d: "7 दिन",
  range30d: "30 दिन",
  rangeAll: "सभी",
  sinceLastVisit: "पिछली विज़िट से",
  noChangeSinceLast: "पिछली विज़िट से कोई बदलाव नहीं",
  normalRangeLabel: "सामान्य सीमा {min}–{max}",
  reviewLabel: "समीक्षा",
  recentReadings: "हाल की रीडिंग",
  moreReadingsNeeded: "ट्रेंड दिखाने के लिए अधिक रीडिंग आवश्यक हैं।",
  readingsInRange: "{count} रीडिंग",
  systolicLabel: "सिस्टोलिक",
  diastolicLabel: "डायस्टोलिक",
  recordedNotInterpreted: "दर्ज किया गया, व्याख्या नहीं",
  needsReviewLabel: "समीक्षा आवश्यक",
  awaitingResultLabel: "परिणाम की प्रतीक्षा",
  disclaimerNoDiagnose: "VivoQuest किसी भी स्थिति का निदान नहीं करता।",
  woundPhotosTitle: "घाव की फ़ोटो",
  pastReports: "पिछली रिपोर्ट",
  pastReportsEmptyDesc: "पूर्ण हुए केयर पीरियड की रिपोर्ट यहाँ दिखती हैं। आपकी नवीनतम रिपोर्ट विज़िट टैब पर है।",
  careTeamMessages: "केयर टीम संदेश",
  storeLabel: "VivoQuest स्टोर",
  menuTipText: "अधिक विकल्प यहाँ हैं: संदेश, अलर्ट, पिछली रिपोर्ट और सहायता।",
  gotIt: "समझ गया",
  moreOptionsLabel: "अधिक विकल्प",
  familyManagementTitle: "परिवार प्रबंधन",
  familyManagementSub: "परिवार को आमंत्रित करें और अनुमतियाँ प्रबंधित करें",
  settingsSub: "भाषा, टेक्स्ट आकार, ऐप लॉक और खाता",
  privacyAndMyDataTitle: "गोपनीयता और मेरा डेटा",
  privacyAndMyDataSub: "आपका डेटा कौन देख सकता है और हटाने के अनुरोध",
  helpAndAboutTitle: "सहायता और जानकारी",
  helpAndAboutSub: "ऐप संस्करण और आपातकालीन जानकारी",
  privacyWhoCanSeeText: "केवल आपके इलाज करने वाले डॉक्टर, आपकी नियुक्त केयर नर्सें (या किसी एक विज़िट के लिए स्वीकृत कवर नर्स), अधिकृत VivoQuest समन्वयक, और आपके द्वारा आमंत्रित परिवार के सदस्य ही आपके देखभाल रिकॉर्ड देख सकते हैं।",
  helpEmergencyDisclaimer: "आपात स्थिति में सीधे अपने अस्पताल या स्थानीय आपातकालीन सेवाओं से संपर्क करें। VivoQuest रोगों का निदान नहीं करता।",
  appVersionLabel: "ऐप संस्करण",
  storeExternalDisclaimer: "आप विक्रेता की वेबसाइट पर जाएँगे। VivoQuest भुगतान संसाधित नहीं करता है।",
  plusMoreAlerts: "+{count} और",
  viewVisitReport: "विज़िट रिपोर्ट देखें",
  treatingDoctorLabel: "उपचार करने वाले डॉक्टर",
  extraChargesChip: "अतिरिक्त शुल्क ₹{amount}",
  chargesAndPaymentsTitle: "शुल्क और भुगतान",
  chargesAndPaymentsSub: "अतिरिक्त सामग्री, विज़िट कुल और स्थिति",
  chargesNoPaymentsHere: "VivoQuest यहाँ भुगतान संसाधित नहीं करता है।",
  askAboutThisCharge: "इस शुल्क के बारे में पूछें",
  updatedByVivoQuest: "VivoQuest द्वारा अपडेट किया गया",
  statusOpen: "बाकी",
  statusSettled: "निपटारा हो गया",
  noChargesTitle: "कोई अतिरिक्त शुल्क नहीं",
  noChargesDesc: "आपकी विज़िट के लिए स्वीकृत अतिरिक्त सामग्री यहाँ दिखेगी।",
  currentPeriodTab: "वर्तमान",
  historyTab: "इतिहास",
  contactSupport: "सहायता से संपर्क करें",
  topicGeneral: "सामान्य",
  topicCharge: "शुल्क",
  topicVisit: "विज़िट",
  topicOther: "अन्य",
  noSupportThreads: "अभी कोई सहायता संदेश नहीं",
  noSupportThreadsDesc: "नीचे VivoQuest सहायता टीम को संदेश भेजें।",
  startSupportMessage: "सहायता को नया संदेश",
  canViewChargesLabel: "शुल्क देख सकते हैं",
  noChargesEmptyDesc: "अभी तक कोई अतिरिक्त शुल्क नहीं है। यदि आपकी नर्स विज़िट के दौरान अतिरिक्त सामग्री या जांच जोड़ती हैं, तो वे यहाँ दिखेंगी।",
  statusPendingConfirmation: "पुष्टि की प्रतीक्षा",
  statusConfirmed: "पुष्ट",
  statusWithdrawn: "वापस लिया गया",
  extraChargesNotedChip: "अतिरिक्त शुल्क दर्ज",
  previousLabel: "पिछली",
  latestLabel: "नवीनतम",
  tileInsurance: "बीमा सहायता",
  tileInsuranceSub: "क्लेम और रिफंड",
  moreInsuranceTitle: "बीमा सहायता",
  moreInsuranceSub: "बीमा, क्लेम और रिफंड प्रबंधित करें",
  insDashboardTitle: "बीमा सहायता",
  insIntroNotice: "अपना स्वास्थ्य शुल्क पहले भुगतान करें। VivoQuest बीमा क्लेम और पात्र रिफंड में आपकी मदद करता है।",
  insPoliciesCountLabel: "पॉलिसियां",
  insActiveClaimsLabel: "सक्रिय क्लेम",
  insRefundedTotalLabel: "रिफंड राशि",
  insMyPolicies: "मेरी बीमा पॉलिसियां",
  insMyPoliciesSub: "पंजीकृत पॉलिसियां और सत्यापन स्थिति देखें",
  insAddPolicy: "बीमा पॉलिसी जोड़ें",
  insAddPolicySub: "3-चरणीय पॉलिसी और दस्तावेज़ पंजीकरण",
  insRaiseClaim: "बीमा क्लेम करें",
  insRaiseClaimSub: "भुगतान की गई सेवाओं के लिए क्लेम जमा करें",
  insTrackClaims: "क्लेम स्थिति ट्रैक करें",
  insTrackClaimsSub: "4-चरणीय सत्यापन, निपटान और रिफंड देखें",
  insPaymentsRefunds: "भुगतान और रिफंड",
  insPaymentsRefundsSub: "अग्रिम भुगतान, निपटान और रिफंड संदर्भ",
  insClaimHistory: "क्लेम इतिहास",
  insClaimHistorySub: "सभी जमा किए गए और पिछले क्लेम",
  insSupport: "बीमा सहायता",
  insSupportSub: "हमारी केयर टीम से मदद लें",
  insStepDetails: "विवरण",
  insStepDocuments: "दस्तावेज़",
  insStepReview: "समीक्षा",
  insCompanyLabel: "बीमा कंपनी *",
  insPolicyNumberLabel: "पॉलिसी नंबर *",
  insPolicyholderLabel: "पॉलिसीधारक का नाम *",
  insPolicyTypeLabel: "पॉलिसी प्रकार",
  insIndividual: "व्यक्तिगत",
  insFamilyFloater: "फैमिली फ्लोटर",
  insRelationshipLabel: "रोगी से संबंध *",
  insSumInsuredLabel: "बीमा राशि (INR)",
  insStartDateLabel: "प्रारंभ तिथि (YYYY-MM-DD) *",
  insExpiryDateLabel: "समाप्ति तिथि (YYYY-MM-DD) *",
  insNextDocuments: "अगला: दस्तावेज़ अपलोड करें",
  insNextReview: "अगला: समीक्षा और सहमति",
  insSubmitPolicy: "सत्यापन के लिए जमा करें",
  insConsentLabel: "मैं VivoQuest को बीमा क्लेम सहायता और अधिकृत दस्तावेज़ साझा करने की अनुमति देता/देती हूं।",
  insConsentRequiredErr: "कृपया जमा करने से पहले सहमति स्वीकार करें।",
  insPolicyValidationErr: "कृपया सभी आवश्यक पॉलिसी विवरण भरें और सही तिथियां दर्ज करें।",
  insPolicySavedMsg: "बीमा पॉलिसी सत्यापन के लिए पंजीकृत हो गई।",
  insNoPoliciesTitle: "अभी कोई बीमा पॉलिसी नहीं",
  insNoPoliciesDesc: "रिफंड क्लेम करने के लिए अपनी स्वास्थ्य बीमा पॉलिसी जोड़ें।",
  insNoClaimsTitle: "अभी कोई बीमा क्लेम नहीं",
  insNoClaimsDesc: "होमकेयर या अतिरिक्त देखभाल के भुगतान के बाद क्लेम करें।",
  insUploadDoc: "फ़ाइल अपलोड करें",
  insReuseDoc: "मौजूदा क्लिनिकल दस्तावेज़ उपयोग करें",
  insMaxFileNote: "PDF, JPEG या PNG · अधिकतम 10 MB प्रति फ़ाइल",
  insDocTypeCard: "बीमा कार्ड",
  insDocTypePolicy: "पॉलिसी दस्तावेज़ (PDF)",
  insDocTypeIdentity: "पहचान दस्तावेज़",
  insDocTypePrescription: "प्रिस्क्रिप्शन",
  insDocTypeDischarge: "डिस्चार्ज समरी",
  insDocTypeOther: "अन्य बीमा दस्तावेज़",
  insSelectPolicyLabel: "बीमा पॉलिसी चुनें",
  insSelectPaymentLabel: "भुगतान की गई सेवा चुनें",
  insRequestedAmountLabel: "अनुरोधित क्लेम राशि (INR)",
  insSubmitClaimBtn: "बीमा क्लेम जमा करें",
  insNoEligiblePayments: "नए क्लेम के लिए कोई भुगतान की गई सेवा उपलब्ध नहीं है।",
  insTrackDocLabel: "दस्तावेज़ सत्यापन",
  insTrackClaimLabel: "बीमा क्लेम",
  insTrackSettlementLabel: "बीमा निपटान",
  insTrackRefundLabel: "रोगी रिफंड",
  insTimelineTitle: "स्थिति समयरेखा",
  insTotalFeeLabel: "कुल शुल्क",
  insOriginalPaidLabel: "मूल भुगतान",
  insApprovedLabel: "स्वीकृत राशि",
  insSettlementReceivedLabel: "प्राप्त निपटान",
  insCancellationRefundLabel: "रद्दीकरण रिफंड",
  insInsuranceRefundLabel: "बीमा रिफंड",
  insOutOfPocketLabel: "अंतिम खर्च",
  insDirectToPatientNote: "बीमा कंपनी ने सीधे आपको भुगतान किया है। अतिरिक्त VivoQuest रिफंड लागू नहीं है।",
  insRefundRefLabel: "रिफंड संदर्भ",
  insRetryBtn: "पुनः प्रयास करें",
  insBackBtn: "वापस",
  insChoosePdfDoc: "PDF या दस्तावेज़ चुनें",
  insChooseGallery: "गैलरी से चुनें",
  insTakePhoto: "फ़ोटो लें",
  insReplaceDoc: "बदलें",
  insRemoveDoc: "हटाएं",
  insViewDoc: "देखें",
  insRetryUpload: "पुनः अपलोड करें",
  insDocRequestsTitle: "अतिरिक्त दस्तावेज़ आवश्यक",
  insResubmitAction: "अपलोड और पुनः जमा करें",
  insWithdrawConsent: "सहमति वापस लें",
  insConsentWithdrawnLabel: "सहमति वापस ली गई",
  insConsentDisclosure: "1. VivoQuest केवल बीमा क्लेम सहायता प्रदान करता है।\n2. स्वास्थ्य सेवा शुल्क का 100% अग्रिम भुगतान आवश्यक है।\n3. क्लेम की मंजूरी बीमा कंपनी और पॉलिसी शर्तों पर निर्भर करती है।\n4. दस्तावेज़ सत्यापन क्लेम मंजूरी की गारंटी नहीं है।\n5. अधिकृत चिकित्सा और बीमा दस्तावेज़ बीमा कंपनी/TPA के साथ साझा किए जा सकते हैं।\n6. रिफंड केवल VivoQuest को पात्र निपटान राशि प्राप्त होने के बाद लागू होगा।\n7. यदि बीमा कंपनी सीधे आपको भुगतान करती है, तो VivoQuest से दोहरा रिफंड नहीं दिया जाएगा।",
  insDocTypeClaimForm: "क्लेम फॉर्म",
  insDocTypeMedReport: "मेडिकल रिपोर्ट",
  insDocTypeInvoice: "सेवा चालान",
  insDocTypeReceipt: "भुगतान रसीद",
  insDocTypeVisitReport: "विज़िट रिपोर्ट",
  insDocTypeSupporting: "सहायक चिकित्सा दस्तावेज़",
  insServiceCategoryLabel: "स्वास्थ्य सेवा श्रेणी",
  insRemainingClaimableLabel: "शेष क्लेम योग्य राशि",
  insExternalRefLabel: "बीमा संदर्भ संख्या",
  insQueryTitle: "बीमा कंपनी की पूछताछ",
  insWithdrawClaimBtn: "क्लेम वापस लें",
  insWithdrawReasonPlaceholder: "क्लेम वापस लेने का कारण...",
  insApprovalNotPaidNote: "स्वीकृत राशि का अर्थ अभी प्राप्त भुगतान नहीं है। VivoQuest को निपटान राशि प्राप्त होने के बाद ही रिफंड लागू होगा।",
  insClaimSubmittedTitle: "क्लेम VivoQuest को जमा हो गया",
  insStatusAwaitingSettlement: "बीमा निपटान की प्रतीक्षा",
  insStatusSettlementVerifying: "निपटान प्राप्त हुआ और सत्यापन जारी है",
  insStatusRefundEligible: "रिफंड पात्र और प्रक्रिया की प्रतीक्षा में",
  insStatusRefundProcessing: "रिफंड प्रक्रिया में है",
  insStatusRefundProcessed: "पेमेंट गेटवे द्वारा रिफंड संसाधित",
  insStatusRefundReview: "रिफंड की समीक्षा आवश्यक है",
};

const MR: TranslationDict = {
  chip: "मर",
  goodMorning: "शुभ सकाळ",
  goodAfternoon: "शुभ दुपार",
  goodEvening: "शुभ संध्याकाळ",
  todaysCare: "आजची काळजी",
  nextVisit: "पुढील नर्स भेट",
  lastVisit: "मागील भेट",
  quickActions: "त्वरित सेवा",
  careTeam: "काळजी पथक",
  healthAlerts: "आरोग्य सूचना",
  latestReport: "ताजा भेट अहवाल",
  allDoneToday: "आजची सर्व कामे १००% पूर्ण",
  markTaken: "घेतले",
  message: "संदेश",
  reports: "अहवाल",
  myPlan: "उपचार योजना",
  visits: "भेटी",
  family: "कुटुंब",
  alerts: "सूचना",
  tileLastVisit: "मागील भेट",
  tileFeeling: "तुम्हाला कसे वाटते",
  tileWeekMeds: "या आठवड्याची औषधे",
  tileExtraCare: "अतिरिक्त काळजी",
  doneToday: "आज पूर्ण",
  tellUs: "आम्हाला सांगा",
  inNormalRange: "सामान्य मर्यादेत",
  needsReview: "तपासणी आवश्यक",
  viewFullReport: "पूर्ण अहवाल पहा",
  downloadPdf: "PDF डाउनलोड करा",
  noDiagnosisDisclaimer: "VivoQuest कोणतेही निदान करत नाही.",
  moodGood: "छान",
  moodOkay: "ठीक",
  moodNotWell: "बरे नाही",
  tellUsHowYouFeel: "तुम्हाला कसे वाटते ते सांगा",
  saveCheckin: "नोंद जतन करा",
  pastCheckins: "मागील नोंदी",
  listening: "ऐकत आहे...",
  stopVoice: "थांबवा",
  speakNote: "बोला",
  messageNurse: "नर्सला संदेश पाठवा",
  sendToAdmin: "अॅडमिनला विनंती पाठवा",
  yourRequests: "तुमच्या विनंत्या",
  adminWillConfirm: "अॅडमिन उपलब्धता तपासून नर्स नेमतील.",
  cancelRequest: "विनंती रद्द करा",
  sharedWithCareTeam: "तुमचे शब्द तुमच्या काळजी पथकासोबत शेअर केले जातात.",
  tomorrow: "उद्या",
  in3Days: "३ दिवसांत",
  pickDate: "तारीख निवडा",
  notice1Day: "विनंतीसाठी किमान १ दिवसाची पूर्वसूचना आवश्यक आहे.",
  asNeeded: "गरजेनुसार",
  noData: "माहिती नाही",
  availableFrom: "पासून उपलब्ध",
  upcoming: "आगामी",
  noActiveCare: "सध्या कोणतीही सक्रिय काळजी सुरू नाही. तुमचे मागील अहवाल अहवाल विभागात आहेत.",
  openReports: "अहवाल पहा",
  reportsWhenComplete: "काळजी कालावधीतील सर्व भेटी पूर्ण झाल्यावर अहवाल येथे दिसतील.",
  deleteReport: "हटवा",
  deleteReportConfirm: "तुमच्या अॅपमधून हा अहवाल काढायचा का? तुमच्या काळजी प्रदात्याकडे प्रत राहील.",
  settingsTitle: "सेटिंग्ज",
  profileSection: "प्रोफाइल",
  languageSection: "भाषा",
  textSizeSection: "मजकूर आकार",
  privacySection: "गोपनीयता आणि सुरक्षा",
  textDefault: "सामान्य",
  textLarge: "मोठा",
  textExtraLarge: "खूप मोठा",
  save: "जतन करा",
  cancel: "रद्द करा",
  edit: "बदला",
  appLock: "अॅप लॉक (फिंगरप्रिंट / फेस)",
  urgentAlertsAlwaysOn: "नेहमी चालू",
  savedToast: "जतन केले",
  nurseUnavailableSlot: "नर्स या वेळी उपलब्ध नाहीत. कृपया दुसरी वेळ निवडा.",
  suggestedFreeTimes: "सुचवलेल्या मोकळ्या वेळा",
  homeLocation: "घराचे स्थान",
  useCurrentLocation: "माझे सध्याचे स्थान वापरा",
  locationPermissionTitle: "स्थान परवानगी आवश्यक",
  locationPermissionBody: "VivoQuest तुमचे स्थान फक्त नियोजित भेटीसाठी तुमच्या नर्सला घर शोधता यावे म्हणून वापरते.",
  homePinLabel: "पिन नाव (उदा. घर, गेट 2)",
  saveHomePin: "घराचे स्थान जतन करा",
  homePinSaved: "घराचे स्थान जतन केले",
  shareLocationWithNurse: "माझे स्थान नर्ससोबत शेअर करा",
  shareLiveLocationToggle: "भेट संपेपर्यंत थेट स्थान शेअर करा",
  locationConsentNote: "फक्त {name} ते पाहू शकतात, फक्त या भेटीसाठी. ते आपोआप थांबते.",
  stopSharingLocation: "शेअरिंग थांबवा",
  locationSharedPin: "या भेटीसाठी स्थान पिन शेअर केला.",
  locationSharingLiveActive: "अॅप उघडे असताना थेट स्थान शेअर होत आहे.",
  shareLocation: "स्थान शेअर करा",
  openInMaps: "मॅप्समध्ये उघडा",
  arrangingNurseBanner: "आम्ही {date} च्या भेटीसाठी नर्सची व्यवस्था करत आहोत. आम्ही तुम्हाला लवकरच कळवू.",
  yourNurseForVisit: "या भेटीसाठी तुमच्या नर्स: {name}",
  nurseAskedToMove: "तुमच्या नर्सने ही भेट पुढे ढकलण्याची विनंती केली आहे",
  logoutTitle: "लॉग आउट",
  logoutConfirmTitle: "VivoQuest मधून लॉग आउट करायचे?",
  logoutConfirmBody: "तुमच्या केअर पोर्टलवर प्रवेश करण्यासाठी तुम्हाला पुन्हा साइन इन करावे लागेल.",
  logoutPendingWarning: "या डिव्हाइसवर न पाठवलेले चेक-इन किंवा औषधांच्या नोंदी आहेत. आता लॉग आउट केल्यास त्या नष्ट होऊ शकतात.",
  nurseArrivedAt: "नर्स {time} वाजता पोहोचल्या",
  visitFinishedAt: "भेट {time} वाजता पूर्ण",
  extraTestsTitle: "अतिरिक्त चाचण्या",
  extraItemsUsedTitle: "वापरलेले अतिरिक्त साहित्य",
  planSegMedicines: "औषधे",
  planSegHealth: "आरोग्य",
  planSegPlan: "योजना",
  approvedByDr: "{name} यांनी मंजूर केले",
  doneTodayProgress: "आज {total} पैकी {done} पूर्ण",
  fullPrescribedList: "संपूर्ण औषधांची यादी ({count})",
  nutritionExerciseTitle: "आहार, व्यायाम आणि सूचना",
  followUpTitle: "फॉलो-अप",
  inDays: "{count} दिवसांत",
  inOneDay: "उद्या",
  todayLabel: "आज",
  daysAgo: "{count} दिवसांपूर्वी",
  readingsNeedAttention: "{count} नोंदींकडे लक्ष देणे आवश्यक आहे. अलर्ट पहा",
  oneReadingNeedsAttention: "1 नोंदीकडे लक्ष देणे आवश्यक आहे. अलर्ट पहा",
  slotDaily: "दररोज",
  slotWhenNeeded: "गरज पडल्यास",
  metricBp: "बीपी",
  metricSugar: "शुगर",
  metricSpo2: "SpO2",
  metricPulse: "नाडी",
  metricTemp: "तापमान",
  metricWeight: "वजन",
  range7d: "7 दिवस",
  range30d: "30 दिवस",
  rangeAll: "सर्व",
  sinceLastVisit: "मागील भेटीपासून",
  noChangeSinceLast: "मागील भेटीपासून बदल नाही",
  normalRangeLabel: "सामान्य श्रेणी {min}–{max}",
  reviewLabel: "तपासा",
  recentReadings: "अलीकडील नोंदी",
  moreReadingsNeeded: "ट्रेंड दाखवण्यासाठी अधिक नोंदी आवश्यक आहेत.",
  readingsInRange: "{count} नोंदी",
  systolicLabel: "सिस्टोलिक",
  diastolicLabel: "डायस्टोलिक",
  recordedNotInterpreted: "नोंदवले, विश्लेषण नाही",
  needsReviewLabel: "पुनरावलोकन आवश्यक",
  awaitingResultLabel: "निकालाची प्रतीक्षा",
  disclaimerNoDiagnose: "VivoQuest कोणतेही निदान करत नाही.",
  woundPhotosTitle: "जखमेचे फोटो",
  pastReports: "मागील अहवाल",
  pastReportsEmptyDesc: "पूर्ण झालेल्या केअर कालावधीचे अहवाल येथे दिसतात. तुमचा ताजा अहवाल भेटी टॅबवर आहे.",
  careTeamMessages: "केअर टीम संदेश",
  storeLabel: "VivoQuest स्टोअर",
  menuTipText: "अधिक पर्याय येथे आहेत: संदेश, अलर्ट, मागील अहवाल आणि मदत.",
  gotIt: "समजले",
  moreOptionsLabel: "अधिक पर्याय",
  familyManagementTitle: "कुटुंब व्यवस्थापन",
  familyManagementSub: "कुटुंबाला आमंत्रित करा आणि परवानग्या व्यवस्थापित करा",
  settingsSub: "भाषा, मजकूर आकार, अॅप लॉक आणि खाते",
  privacyAndMyDataTitle: "गोपनीयता आणि माझा डेटा",
  privacyAndMyDataSub: "तुमचा डेटा कोण पाहू शकते आणि हटवण्याच्या विनंत्या",
  helpAndAboutTitle: "मदत आणि माहिती",
  helpAndAboutSub: "अॅप आवृत्ती आणि आपत्कालीन मार्गदर्शन",
  privacyWhoCanSeeText: "फक्त तुमचे उपचार करणारे डॉक्टर, तुमच्या नेमलेल्या केअर नर्स (किंवा एका भेटीसाठी स्वीकारलेल्या कव्हर नर्स), अधिकृत VivoQuest समन्वयक आणि तुम्ही आमंत्रित केलेले कुटुंबीय तुमची काळजी माहिती पाहू शकतात.",
  helpEmergencyDisclaimer: "आपत्कालीन परिस्थितीत थेट तुमच्या रुग्णालयाशी किंवा स्थानिक आपत्कालीन सेवांशी संपर्क साधा. VivoQuest रोगांचे निदान करत नाही.",
  appVersionLabel: "अॅप आवृत्ती",
  storeExternalDisclaimer: "तुम्ही विक्रेत्याच्या वेबसाइटवर जाल. VivoQuest पेमेंट प्रक्रिया करत नाही.",
  plusMoreAlerts: "+{count} अधिक",
  viewVisitReport: "भेट अहवाल पहा",
  treatingDoctorLabel: "उपचार करणारे डॉक्टर",
  extraChargesChip: "अतिरिक्त शुल्क ₹{amount}",
  chargesAndPaymentsTitle: "शुल्क आणि देयके",
  chargesAndPaymentsSub: "अतिरिक्त साहित्य, भेट रक्कम आणि स्थिती",
  chargesNoPaymentsHere: "VivoQuest येथे पेमेंट प्रक्रिया करत नाही.",
  askAboutThisCharge: "या शुल्काबद्दल विचारा",
  updatedByVivoQuest: "VivoQuest ने अद्यतनित केले",
  statusOpen: "खुले",
  statusSettled: "पूर्ण",
  noChargesTitle: "कोणतेही अतिरिक्त शुल्क नाही",
  noChargesDesc: "तुमच्या भेटीसाठी मंजूर केलेले अतिरिक्त साहित्य येथे दिसेल.",
  currentPeriodTab: "सध्याचे",
  historyTab: "इतिहास",
  contactSupport: "मदतीसाठी संपर्क साधा",
  topicGeneral: "सामान्य",
  topicCharge: "शुल्क",
  topicVisit: "भेट",
  topicOther: "इतर",
  noSupportThreads: "अद्याप कोणतेही मदत संदेश नाहीत",
  noSupportThreadsDesc: "खाली VivoQuest सपोर्ट टीमला संदेश पाठवा.",
  startSupportMessage: "सपोर्टला नवीन संदेश",
  canViewChargesLabel: "शुल्क पाहू शकतात",
  noChargesEmptyDesc: "आतापर्यंत कोणतेही अतिरिक्त शुल्क नाही. तुमच्या नर्सने भेटीदरम्यान अतिरिक्त साहित्य किंवा चाचण्या जोडल्यास त्या येथे दिसतील.",
  statusPendingConfirmation: "पुष्टीकरणाची प्रतीक्षा",
  statusConfirmed: "निश्चित",
  statusWithdrawn: "मागे घेतले",
  extraChargesNotedChip: "अतिरिक्त शुल्क नोंदवले",
  previousLabel: "मागील",
  latestLabel: "नवीनतम",
  tileInsurance: "विमा सहाय्य",
  tileInsuranceSub: "क्लेम आणि परतावा",
  moreInsuranceTitle: "विमा सहाय्य",
  moreInsuranceSub: "विमा, क्लेम आणि परतावा व्यवस्थापित करा",
  insDashboardTitle: "विमा सहाय्य",
  insIntroNotice: "तुमचे आरोग्य सेवा शुल्क आगाऊ भरा. VivoQuest तुम्हाला विमा क्लेम आणि पात्र परताव्यासाठी मदत करते.",
  insPoliciesCountLabel: "पॉलिसी",
  insActiveClaimsLabel: "सक्रिय क्लेम",
  insRefundedTotalLabel: "परतावा",
  insMyPolicies: "माझ्या विमा पॉलिसी",
  insMyPoliciesSub: "नोंदणीकृत पॉलिसी आणि पडताळणी स्थिती पहा",
  insAddPolicy: "विमा पॉलिसी जोडा",
  insAddPolicySub: "३-टप्प्यांची पॉलिसी आणि कागदपत्र नोंदणी",
  insRaiseClaim: "विमा क्लेम नोंदवा",
  insRaiseClaimSub: "भरलेल्या सेवांसाठी क्लेम सादर करा",
  insTrackClaims: "क्लेम स्थिती पहा",
  insTrackClaimsSub: "४-टप्प्यांची पडताळणी, सेटलमेंट आणि परतावा",
  insPaymentsRefunds: "देयके आणि परतावा",
  insPaymentsRefundsSub: "आगाऊ पेमेंट, सेटलमेंट आणि परतावा संदर्भ",
  insClaimHistory: "क्लेम इतिहास",
  insClaimHistorySub: "सर्व सादर केलेले व मागील क्लेम",
  insSupport: "विमा सहाय्य मदत",
  insSupportSub: "आमच्या केअर टीमकडून मदत घ्या",
  insStepDetails: "तपशील",
  insStepDocuments: "कागदपत्रे",
  insStepReview: "पुनरावलोकन",
  insCompanyLabel: "विमा कंपनी *",
  insPolicyNumberLabel: "पॉलिसी क्रमांक *",
  insPolicyholderLabel: "पॉलिसीधारकाचे नाव *",
  insPolicyTypeLabel: "पॉलिसी प्रकार",
  insIndividual: "वैयक्तिक",
  insFamilyFloater: "फॅमिली फ्लोटर",
  insRelationshipLabel: "रुग्णाशी नाते *",
  insSumInsuredLabel: "विमा रक्कम (INR)",
  insStartDateLabel: "सुरुवातीची तारीख (YYYY-MM-DD) *",
  insExpiryDateLabel: "अंतिम तारीख (YYYY-MM-DD) *",
  insNextDocuments: "पुढे: कागदपत्रे अपलोड करा",
  insNextReview: "पुढे: पुनरावलोकन आणि संमती",
  insSubmitPolicy: "पडताळणीसाठी पाठवा",
  insConsentLabel: "मी VivoQuest ला विमा क्लेम सहाय्य आणि अधिकृत कागदपत्रे विमा कंपनीसोबत शेअर करण्याची संमती देतो/देते.",
  insConsentRequiredErr: "कृपया सादर करण्यापूर्वी संमती निवडा.",
  insPolicyValidationErr: "कृपया सर्व आवश्यक पॉलिसी तपशील भरा आणि वैध तारखा तपासा.",
  insPolicySavedMsg: "विमा पॉलिसी पडताळणीसाठी नोंदवली गेली.",
  insNoPoliciesTitle: "अद्याप कोणतीही विमा पॉलिसी नाही",
  insNoPoliciesDesc: "परतावा क्लेम करण्यासाठी तुमची आरोग्य विमा पॉलिसी जोडा.",
  insNoClaimsTitle: "अद्याप कोणताही विमा क्लेम नाही",
  insNoClaimsDesc: "होमकेअर किंवा अतिरिक्त सेवा शुल्क भरल्यानंतर क्लेम नोंदवा.",
  insUploadDoc: "फाइल अपलोड करा",
  insReuseDoc: "पूर्वीची क्लिनिकल कागदपत्रे वापरा",
  insMaxFileNote: "PDF, JPEG किंवा PNG · कमाल 10 MB प्रति फाइल",
  insDocTypeCard: "विमा कार्ड",
  insDocTypePolicy: "पॉलिसी दस्तऐवज (PDF)",
  insDocTypeIdentity: "ओळखपत्र",
  insDocTypePrescription: "प्रिस्क्रिप्शन",
  insDocTypeDischarge: "डिस्चार्ज समरी",
  insDocTypeOther: "इतर विमा कागदपत्रे",
  insSelectPolicyLabel: "विमा पॉलिसी निवडा",
  insSelectPaymentLabel: "भरलेली सेवा निवडा",
  insRequestedAmountLabel: "मागितलेली क्लेम रक्कम (INR)",
  insSubmitClaimBtn: "विमा क्लेम सादर करा",
  insNoEligiblePayments: "नवीन क्लेमसाठी कोणतेही भरलेले पेमेंट उपलब्ध नाही.",
  insTrackDocLabel: "कागदपत्र पडताळणी",
  insTrackClaimLabel: "विमा क्लेम",
  insTrackSettlementLabel: "विमा सेटलमेंट",
  insTrackRefundLabel: "रुग्ण परतावा",
  insTimelineTitle: "स्थिती टाइमलाइन",
  insTotalFeeLabel: "एकूण शुल्क",
  insOriginalPaidLabel: "मूळ भरलेली रक्कम",
  insApprovedLabel: "मंजूर रक्कम",
  insSettlementReceivedLabel: "मिळालेले सेटलमेंट",
  insCancellationRefundLabel: "रद्द परतावा",
  insInsuranceRefundLabel: "विमा परतावा",
  insOutOfPocketLabel: "अंतिम खर्च",
  insDirectToPatientNote: "विमा कंपनीने थेट तुम्हाला रक्कम दिली आहे. VivoQuest कडून दुहेरी परतावा लागू नाही.",
  insRefundRefLabel: "परतावा संदर्भ",
  insRetryBtn: "पुन्हा प्रयत्न करा",
  insBackBtn: "मागे",
  insChoosePdfDoc: "PDF किंवा दस्तऐवज निवडा",
  insChooseGallery: "गॅलरीमधून निवडा",
  insTakePhoto: "फोटो काढा",
  insReplaceDoc: "बदला",
  insRemoveDoc: "काढा",
  insViewDoc: "पहा",
  insRetryUpload: "पुन्हा अपलोड करा",
  insDocRequestsTitle: "अतिरिक्त कागदपत्रे आवश्यक",
  insResubmitAction: "अपलोड आणि पुन्हा पाठवा",
  insWithdrawConsent: "संमती मागे घ्या",
  insConsentWithdrawnLabel: "संमती मागे घेतली",
  insConsentDisclosure: "१. VivoQuest फक्त विमा क्लेम सहाय्य प्रदान करते.\n२. आरोग्य सेवा शुल्काचे १००% आगाऊ पेमेंट आवश्यक आहे.\n३. क्लेम मंजुरी ही विमा कंपनी व पॉलिसी अटींवर अवलंबून असते.\n४. कागदपत्र पडताळणी म्हणजे क्लेम मंजुरीची हमी नाही.\n५. अधिकृत वैद्यकीय व विमा कागदपत्रे तुमच्या विमा कंपनी/TPA सोबत शेअर केली जाऊ शकतात.\n६. VivoQuest ला पात्र सेटलमेंट रक्कम मिळाल्यानंतरच परतावा लागू होतो.\n७. विमा कंपनीने थेट तुम्हाला पैसे दिल्यास VivoQuest कडून दुहेरी परतावा दिला जाणार नाही.",
  insDocTypeClaimForm: "क्लेम फॉर्म",
  insDocTypeMedReport: "वैद्यकीय अहवाल",
  insDocTypeInvoice: "सेवा बिल",
  insDocTypeReceipt: "पेमेंट पावती",
  insDocTypeVisitReport: "भेट अहवाल",
  insDocTypeSupporting: "पूरक वैद्यकीय कागदपत्रे",
  insServiceCategoryLabel: "आरोग्य सेवा श्रेणी",
  insRemainingClaimableLabel: "उर्वरित क्लेम पात्र रक्कम",
  insExternalRefLabel: "विमा कंपनी संदर्भ",
  insQueryTitle: "विमा कंपनीची विचारणा",
  insWithdrawClaimBtn: "क्लेम मागे घ्या",
  insWithdrawReasonPlaceholder: "क्लेम मागे घेण्याचे कारण...",
  insApprovalNotPaidNote: "मंजूर रक्कम म्हणजे रक्कम मिळाली असे नाही. VivoQuest ला सेटलमेंट मिळाल्यानंतरच परतावा लागू होतो.",
  insClaimSubmittedTitle: "क्लेम VivoQuest कडे सादर झाला",
  insStatusAwaitingSettlement: "विमा सेटलमेंटची प्रतीक्षा",
  insStatusSettlementVerifying: "सेटलमेंट प्राप्त झाले असून पडताळणी सुरू आहे",
  insStatusRefundEligible: "परतावा पात्र व प्रक्रियेची प्रतीक्षा",
  insStatusRefundProcessing: "परतावा प्रक्रिया सुरू आहे",
  insStatusRefundProcessed: "पेमेंट गेटवेद्वारे परतावा प्रक्रिया पूर्ण",
  insStatusRefundReview: "परताव्याचे पुनरावलोकन आवश्यक",
};

export const STRINGS: Record<AppLang, TranslationDict> = {
  en: EN,
  hi: HI,
  mr: MR,
};

export function getStr(
  lang: AppLang,
  key: keyof TranslationDict,
  params?: Record<string, string | number>
): string {
  const raw = STRINGS[lang]?.[key] || EN[key];
  if (!params) return raw;
  return formatTemplate(raw, params, String(key));
}

export function formatStr(
  lang: AppLang,
  key: keyof TranslationDict,
  params: Record<string, string | number> = {}
): string {
  const raw = STRINGS[lang]?.[key] || EN[key];
  return formatTemplate(raw, params, String(key));
}

function formatTemplate(
  template: string,
  params: Record<string, string | number>,
  keyName: string
): string {
  let out = template;
  for (const [k, v] of Object.entries(params)) {
    out = out.split(`{${k}}`).join(String(v));
  }
  const leftover = out.match(/\{[a-zA-Z0-9_]+\}/g);
  if (leftover && leftover.length > 0) {
    if (typeof __DEV__ !== "undefined" && __DEV__) {
      console.warn(`[i18n] Unreplaced placeholder(s) ${leftover.join(", ")} in key "${keyName}"`);
    }
    out = out.replace(/\{[a-zA-Z0-9_]+\}/g, "").replace(/\s{2,}/g, " ").trim();
  }
  return out;
}

export type NurseTranslationKey =
  | "tabToday"
  | "tabPatients"
  | "tabTasks"
  | "tabMessages"
  | "tabMore"
  | "comingSoonTitle"
  | "comingSoonBody"
  | "notifications"
  | "markAllRead"
  | "urgentSection"
  | "todaySection"
  | "earlierSection"
  | "noNotifications"
  | "noNotificationsDesc"
  | "proposedVisitsGrouped"
  | "patientAcceptedGrouped"
  | "updatesGrouped"
  | "swipeToDismiss"
  | "signOut"
  | "onlineSynced"
  | "offlineSyncing"
  | "visitsLeftToday"
  | "noVisitsLeftToday"
  | "nextVisitEyebrow"
  | "prepareVisit"
  | "patientOverview"
  | "visitsDone"
  | "awaitingSync"
  | "openEscalations"
  | "todaysVisits"
  | "seeAll"
  | "upcomingVisits"
  | "noVisitsToday"
  | "assignedPatients"
  | "searchPatientsPlaceholder"
  | "filterAll"
  | "filterToday"
  | "filterNeedsAttention"
  | "offlineCachedPatients"
  | "noActivePatients"
  | "lastRecordedVitals"
  | "noVitalsRecorded"
  | "latestCheckin"
  | "noCheckinsYet"
  | "autoTranslated"
  | "showOriginal"
  | "showTranslation"
  | "adviseDoctorBanner"
  | "carePlanToday"
  | "noCarePlan"
  | "overviewBtn"
  | "prepareBtn"
  | "reportsToFill"
  | "startReport"
  | "offlineSavedDevice"
  | "onlineWaitingUpload"
  | "proposeNewTime"
  | "acceptVisit"
  | "viewReport"
  | "editReport"
  | "askAdminToEdit"
  | "outsideThresholds"
  | "disclaimerNoDiagnose"
  | "savedOfflineQueued"
  | "goalsForVisit"
  | "suppliesTitle"
  | "saveDraft"
  | "draftSaved"
  | "completeVisit"
  | "visitCompleted"
  | "backToTodaysVisits"
  | "cantAttendVisit"
  | "cantAttendTitle"
  | "cantAttendSubtitle"
  | "reasonSick"
  | "reasonEmergency"
  | "reasonTransport"
  | "reasonOther"
  | "noteOptional"
  | "confirmCantAttend"
  | "reassignedTo"
  | "alertedAdminResponsible"
  | "assignedAsReplacement"
  | "decline"
  | "declineConfirmTitle"
  | "declineConfirmBody"
  | "navigate"
  | "openAddressInMaps"
  | "patientSharingLive"
  | "openInMaps"
  | "leaveAndAvailability"
  | "leaveAndAvailabilitySub"
  | "leave48hNote"
  | "affectedVisitsPreview"
  | "affectedVisitsZero"
  | "startDate"
  | "endDate"
  | "leaveType"
  | "leaveTypeLeave"
  | "leaveReason"
  | "submitLeaveRequest"
  | "myLeaveRequests"
  | "noLeaveRequests"
  | "statusRequested"
  | "statusApproved"
  | "statusRejected"
  | "leaveSubmitted"
  | "otherVisitsStayWithYou"
  | "findCoverNurse"
  | "moveToAnotherDay"
  | "noNurseAskAdmin"
  | "sendRequest"
  | "waitingForCover"
  | "pickAnotherNurse"
  | "seenPatientBefore"
  | "visitsTodayLoad"
  | "noCoverCandidates"
  | "patientMustAcceptTime"
  | "blockCriticalVisit"
  | "blockFirstVisit"
  | "blockTooFar"
  | "sendToAdmin"
  | "adminInformedResponsible"
  | "coverRequestTitle"
  | "coveringFor"
  | "coveredBy"
  | "accept"
  | "expiresIn"
  | "selectVisitsOptional"
  | "continueBtn"
  | "markArrived"
  | "markFinished"
  | "savedOnDevice"
  | "extrasStepTitle"
  | "addExtraTest"
  | "addExtraItems"
  | "handoverNoteTitle"
  | "resultReady"
  | "awaitingResult"
  | "awaitingResultsTab"
  | "addResultBtn"
  | "recordedNotInterpreted"
  | "patientAgreedCost"
  | "extraItemsSummary"
  | "searchPatientPlaceholder"
  | "overdueBadge"
  | "woundPhotoComparison"
  | "previousPhoto"
  | "latestPhoto"
  | "logoutQueueWarning"
  | "staySignedIn"
  | "signOutAnyway"
  | "callBtn"
  | "messageBtn"
  | "numberNotSharedUseMessage"
  | "cancelRequestBtn"
  | "coverAcceptedBanner"
  | "coverDeclinedBanner"
  | "coverExpiredBanner"
  | "askingYouToCover"
  | "colleagueAskingToCover"
  | "patientsSegment"
  | "nursesSegment"
  | "coverForTopic"
  | "coverRequestTopic"
  | "nurseChatNotice"
  | "noNurseThreads"
  | "noNurseThreadsDesc"
  | "threadClosedNotice"
  | "nurseMessagesBanner"
  | "workPhoneLabel"
  | "workPhonePlaceholder"
  | "sharePhoneLabel"
  | "sharePhoneDesc"
  | "saveContactBtn"
  | "contactSavedMsg"
  | "nurseRoleLabel"
  | "cancelCoverNeedsBackend"
  | "phoneTeamVisibilityNotice"
  | "workPhoneRequiredError"
  | "savedToast"
  | "addWorkPhoneGateTitle"
  | "addWorkPhoneGateDesc"
  | "saveAndContinueBtn"
  | "profileAndSettings"
  | "assignedPatientsMenu"
  | "syncCentreMenu"
  | "helpPrivacyMenu"
  | "candidatePhoneMissingError"
  | "offlineGateNotice"
  | "retryBtn"
  | "saveBtn"
  | "tabRequests"
  | "tabMyVisits"
  | "tabProfile"
  | "requestsTitle"
  | "requestsSubtitle"
  | "noNewRequests"
  | "youWillEarn"
  | "acceptRequest"
  | "notInterested"
  | "requestAlreadyTaken"
  | "offlineRequestsBanner"
  | "myVisitsTitle"
  | "staffUpcomingTab"
  | "completedVisits"
  | "noAssignedVisits"
  | "whatHelpIsNeeded"
  | "openMap"
  | "messagePatient"
  | "staffEarningsLabel"
  | "completeVisitBtn"
  | "tasksCompletedLabel"
  | "visitNotesLabel"
  | "staffProfileTitle"
  | "staffTypeNursing"
  | "staffTypeNonNursing"
  | "idVerificationLabel"
  | "idStatusVerified"
  | "idStatusPending"
  | "idStatusRejected"
  | "idStatusUnverified"
  | "availabilityAndLeave"
  | "languageLabel"
  | "signOutBtn";

const NURSE_EN: Record<NurseTranslationKey, string> = {
  tabToday: "Today",
  tabPatients: "Patients",
  tabTasks: "Tasks",
  tabMessages: "Messages",
  tabMore: "More",
  comingSoonTitle: "Coming in next step",
  comingSoonBody: "This nurse workspace view will be enabled in the next build step.",
  notifications: "Notifications",
  markAllRead: "Mark all as read",
  urgentSection: "Urgent",
  todaySection: "Today",
  earlierSection: "Earlier",
  noNotifications: "No notifications yet",
  noNotificationsDesc: "Visit proposals, confirmations, and care updates will appear here.",
  proposedVisitsGrouped: "{count} new visits proposed",
  patientAcceptedGrouped: "{count} visits confirmed by patients",
  updatesGrouped: "{count} updates",
  swipeToDismiss: "Swipe left to dismiss",
  signOut: "Sign Out",
  onlineSynced: "Online · all changes synced",
  offlineSyncing: "Offline · {count} awaiting sync",
  visitsLeftToday: "{count} visits left today. Your records are up to date.",
  noVisitsLeftToday: "All caught up for today. Your records are up to date.",
  nextVisitEyebrow: "NEXT VISIT",
  prepareVisit: "Prepare visit",
  patientOverview: "Patient overview",
  visitsDone: "Visits done",
  awaitingSync: "Awaiting sync",
  openEscalations: "Open escalations",
  todaysVisits: "Today's visits",
  seeAll: "See all",
  upcomingVisits: "Upcoming visits",
  noVisitsToday: "No visits scheduled for today.",
  assignedPatients: "Assigned patients",
  searchPatientsPlaceholder: "Search by name or area",
  filterAll: "All",
  filterToday: "Today",
  filterNeedsAttention: "Needs attention",
  offlineCachedPatients: "{count} active patient records cached for offline use",
  noActivePatients: "No active assigned patients right now.",
  lastRecordedVitals: "Last recorded vitals",
  noVitalsRecorded: "No vitals recorded yet.",
  latestCheckin: "Patient check-in",
  noCheckinsYet: "No check-ins recorded yet.",
  autoTranslated: "Auto-translated",
  showOriginal: "Show original",
  showTranslation: "Show translation",
  adviseDoctorBanner: "Advise doctor review — urgent check-in reported",
  carePlanToday: "Approved care plan",
  noCarePlan: "No approved care plan yet.",
  overviewBtn: "Overview",
  prepareBtn: "Prepare",
  reportsToFill: "Reports to fill",
  startReport: "Start report",
  offlineSavedDevice: "Offline · working on device",
  onlineWaitingUpload: "Online · {count} waiting to upload",
  proposeNewTime: "Propose new time",
  acceptVisit: "Accept visit",
  viewReport: "View report",
  editReport: "Edit report",
  askAdminToEdit: "Ask admin to edit this report.",
  outsideThresholds: "Outside the clinician's thresholds, needs review",
  disclaimerNoDiagnose: "VivoQuest does not diagnose conditions.",
  savedOfflineQueued: "Saved on this device, will upload when online",
  goalsForVisit: "Goals for this visit",
  suppliesTitle: "Supplies",
  saveDraft: "Save draft",
  draftSaved: "Draft saved on device",
  completeVisit: "Complete visit",
  visitCompleted: "Visit completed",
  backToTodaysVisits: "Back to today's visits",
  cantAttendVisit: "I can't attend this visit",
  cantAttendTitle: "Can't attend this visit?",
  cantAttendSubtitle: "Tell us why so we can find a replacement nurse right away.",
  reasonSick: "Sick",
  reasonEmergency: "Emergency",
  reasonTransport: "Transport problem",
  reasonOther: "Other",
  noteOptional: "Add a note (optional)",
  confirmCantAttend: "Confirm & notify team",
  reassignedTo: "Reassigned to {name}",
  alertedAdminResponsible: "We have alerted the admin. You remain responsible until a replacement is confirmed.",
  assignedAsReplacement: "Assigned to you as a replacement",
  decline: "Decline",
  declineConfirmTitle: "Decline this assignment?",
  declineConfirmBody: "Declining returns this visit to the team so another nurse can be assigned. Available for 30 minutes after assignment.",
  navigate: "Navigate",
  openAddressInMaps: "Open address in Maps",
  patientSharingLive: "Patient is sharing live location",
  openInMaps: "Open in Maps",
  leaveAndAvailability: "Leave and availability",
  leaveAndAvailabilitySub: "Request time off and view your leave requests",
  leave48hNote: "Visits within 48 hours are reassigned immediately; later ones after admin approval.",
  affectedVisitsPreview: "{count} scheduled visit(s) overlap these dates.",
  affectedVisitsZero: "No scheduled visits overlap these dates.",
  startDate: "Start date (YYYY-MM-DD)",
  endDate: "End date (YYYY-MM-DD)",
  leaveType: "Type",
  leaveTypeLeave: "Leave",
  leaveReason: "Reason",
  submitLeaveRequest: "Submit request",
  myLeaveRequests: "My requests",
  noLeaveRequests: "No leave requests submitted yet.",
  statusRequested: "Requested",
  statusApproved: "Approved",
  statusRejected: "Rejected",
  leaveSubmitted: "Leave request submitted",
  otherVisitsStayWithYou: "Your other visits with this patient stay with you.",
  findCoverNurse: "Find a cover nurse",
  moveToAnotherDay: "Move to another day",
  noNurseAskAdmin: "No nurse available, ask admin",
  sendRequest: "Send request",
  waitingForCover: "Waiting for {name} (expires in {time})",
  pickAnotherNurse: "Pick another nurse",
  seenPatientBefore: "Seen this patient before",
  visitsTodayLoad: "{count} visits today",
  noCoverCandidates: "No eligible cover nurses are available right now.",
  patientMustAcceptTime: "The patient must accept the new time.",
  blockCriticalVisit: "Critical visit — cannot reschedule. Please find a cover nurse or ask admin.",
  blockFirstVisit: "First visit — cannot reschedule. Please find a cover nurse or ask admin.",
  blockTooFar: "More than 2 days away — cannot reschedule. Please find a cover nurse or ask admin.",
  sendToAdmin: "Send to admin",
  adminInformedResponsible: "Admin has been informed. You remain responsible until someone is confirmed.",
  coverRequestTitle: "Cover request",
  coveringFor: "Covering for {name}",
  coveredBy: "Covered by {name}",
  accept: "Accept",
  expiresIn: "Expires in {time}",
  selectVisitsOptional: "Include other upcoming visits (optional)",
  continueBtn: "Continue",
  markArrived: "Arrived",
  markFinished: "Finished",
  savedOnDevice: "Saved on this device",
  extrasStepTitle: "Extras",
  addExtraTest: "+ Add extra test",
  addExtraItems: "+ Add extra items used",
  handoverNoteTitle: "Handover note (internal)",
  resultReady: "Result ready",
  awaitingResult: "Awaiting result",
  awaitingResultsTab: "Awaiting results",
  addResultBtn: "Add result",
  recordedNotInterpreted: "Recorded, not interpreted",
  patientAgreedCost: "Patient or family agreed to the extra cost",
  extraItemsSummary: "Extra items this visit: ₹{amount} (needs admin approval)",
  searchPatientPlaceholder: "Search patient name",
  overdueBadge: "Overdue",
  woundPhotoComparison: "Wound photo comparison",
  previousPhoto: "Previous",
  latestPhoto: "Latest",
  logoutQueueWarning: "{count} report(s)/event(s) have not been uploaded. If you sign out now they may be lost.",
  staySignedIn: "Stay signed in",
  signOutAnyway: "Sign out anyway",
  callBtn: "Call",
  messageBtn: "Message",
  numberNotSharedUseMessage: "Number not shared. Use Message.",
  cancelRequestBtn: "Cancel request",
  coverAcceptedBanner: "{name} accepted. She will cover {date}. Your other visits stay with you.",
  coverDeclinedBanner: "{name} declined this cover request. Pick another nurse below.",
  coverExpiredBanner: "Request to {name} expired. Pick another nurse below.",
  askingYouToCover: "{name} is asking you to cover",
  colleagueAskingToCover: "A colleague is asking you to cover",
  patientsSegment: "Patients",
  nursesSegment: "Nurses",
  coverForTopic: "Cover for {date}",
  coverRequestTopic: "Cover request",
  nurseChatNotice: "Do not share the patient's name or health details here until the request is accepted.",
  noNurseThreads: "No nurse chats yet",
  noNurseThreadsDesc: "Messages with colleague nurses about cover requests will appear here.",
  threadClosedNotice: "This conversation is closed.",
  nurseMessagesBanner: "Nurse-to-nurse coordination only. Never share patient names or health details before cover is accepted.",
  workPhoneLabel: "Work phone",
  workPhonePlaceholder: "e.g. +91 98200 12345",
  sharePhoneLabel: "Show my number to other nurses",
  sharePhoneDesc: "When on, other nurses in your team can call you during cover requests.",
  saveContactBtn: "Save contact settings",
  contactSavedMsg: "Contact settings saved.",
  nurseRoleLabel: "Care Nurse",
  cancelCoverNeedsBackend: "Cancelling a pending cover request requires backend support (POST /nurse/cover-requests/{id}/cancel).",
  phoneTeamVisibilityNotice: "This number is visible to nurses in your team.",
  workPhoneRequiredError: "Enter a valid 10-digit Indian mobile number (optional +91).",
  savedToast: "Saved",
  addWorkPhoneGateTitle: "Add your work phone to continue",
  addWorkPhoneGateDesc: "Your work phone is required so team nurses can reach you for visit cover.",
  saveAndContinueBtn: "Save and continue",
  profileAndSettings: "Profile and settings",
  assignedPatientsMenu: "Assigned patients",
  syncCentreMenu: "Sync centre",
  helpPrivacyMenu: "Help, privacy and security",
  candidatePhoneMissingError: "Some cover candidates are missing a work phone and were hidden.",
  offlineGateNotice: "You appear to be offline. Connect to the internet to verify your work phone.",
  retryBtn: "Retry",
  saveBtn: "Save",
  tabRequests: "Requests",
  tabMyVisits: "My visits",
  tabProfile: "Profile",
  requestsTitle: "Open Requests",
  requestsSubtitle: "First to accept gets the visit",
  noNewRequests: "No new requests right now",
  youWillEarn: "You will earn",
  acceptRequest: "Accept",
  notInterested: "Not interested",
  requestAlreadyTaken: "This request has already been taken",
  offlineRequestsBanner: "Offline · showing cached requests. Connect to accept.",
  myVisitsTitle: "My Visits",
  staffUpcomingTab: "Upcoming",
  completedVisits: "Completed",
  noAssignedVisits: "No visits assigned yet.",
  whatHelpIsNeeded: "What help is needed",
  openMap: "Open in Maps",
  messagePatient: "Message Patient",
  staffEarningsLabel: "Your earnings",
  completeVisitBtn: "Complete Visit",
  tasksCompletedLabel: "Tasks completed",
  visitNotesLabel: "Visit notes",
  staffProfileTitle: "Staff Profile",
  staffTypeNursing: "Nursing Staff",
  staffTypeNonNursing: "Non-nursing Care Attendant",
  idVerificationLabel: "ID Verification",
  idStatusVerified: "Verified",
  idStatusPending: "Pending review",
  idStatusRejected: "Rejected",
  idStatusUnverified: "Not verified",
  availabilityAndLeave: "Availability and Leave",
  languageLabel: "Language",
  signOutBtn: "Sign Out",
};

const NURSE_HI: Partial<Record<NurseTranslationKey, string>> = {
  tabToday: "आज",
  tabPatients: "मरीज़",
  tabTasks: "कार्य",
  tabMessages: "संदेश",
  tabMore: "अधिक",
  comingSoonTitle: "अगले चरण में उपलब्ध",
  comingSoonBody: "यह नर्स स्क्रीन अगले बिल्ड चरण में जोड़ी जाएगी।",
  notifications: "सूचनाएँ",
  markAllRead: "सभी पढ़ा हुआ मानें",
  urgentSection: "अत्यावश्यक",
  todaySection: "आज",
  earlierSection: "पहले",
  noNotifications: "अभी कोई सूचना नहीं",
  noNotificationsDesc: "विज़िट प्रस्ताव, पुष्टि और देखभाल अपडेट यहाँ दिखेंगे।",
  proposedVisitsGrouped: "{count} नई विज़िट प्रस्तावित",
  patientAcceptedGrouped: "मरीज़ों द्वारा {count} विज़िट की पुष्टि",
  updatesGrouped: "{count} अपडेट",
  swipeToDismiss: "हटाने के लिए बाएँ स्वाइप करें",
  signOut: "लॉग आउट",
  onlineSynced: "ऑनलाइन · सभी बदलाव सिंक हैं",
  offlineSyncing: "ऑफ़लाइन · {count} सिंक की प्रतीक्षा में",
  visitsLeftToday: "आज {count} विज़िट शेष हैं। आपके रिकॉर्ड अपडेट हैं।",
  noVisitsLeftToday: "आज के लिए सभी विज़िट पूर्ण।",
  nextVisitEyebrow: "अगली विज़िट",
  prepareVisit: "विज़िट तैयार करें",
  patientOverview: "मरीज़ विवरण",
  visitsDone: "पूर्ण विज़िट",
  awaitingSync: "सिंक प्रतीक्षारत",
  openEscalations: "खुले एस्केलेशन",
  todaysVisits: "आज की विज़िट",
  seeAll: "सभी देखें",
  upcomingVisits: "आगामी विज़िट",
  noVisitsToday: "आज कोई विज़िट निर्धारित नहीं है।",
  assignedPatients: "नियुक्त मरीज़",
  searchPatientsPlaceholder: "नाम या क्षेत्र से खोजें",
  filterAll: "सभी",
  filterToday: "आज",
  filterNeedsAttention: "ध्यान आवश्यक",
  offlineCachedPatients: "{count} सक्रिय मरीज़ रिकॉर्ड ऑफ़लाइन उपयोग के लिए सहेजे गए",
  noActivePatients: "अभी कोई सक्रिय मरीज़ नहीं है।",
  lastRecordedVitals: "अंतिम दर्ज वाइटल्स",
  noVitalsRecorded: "अभी तक कोई वाइटल्स दर्ज नहीं।",
  latestCheckin: "मरीज़ चेक-इन",
  noCheckinsYet: "अभी तक कोई चेक-इन नहीं।",
  autoTranslated: "स्वतः अनुवादित",
  showOriginal: "मूल दिखाएँ",
  showTranslation: "अनुवाद दिखाएँ",
  adviseDoctorBanner: "डॉक्टर की सलाह आवश्यक — तात्कालिक चेक-इन",
  carePlanToday: "स्वीकृत देखभाल योजना",
  noCarePlan: "अभी तक कोई स्वीकृत योजना नहीं।",
  overviewBtn: "विवरण",
  prepareBtn: "तैयार करें",
  reportsToFill: "भरी जाने वाली रिपोर्ट",
  startReport: "रिपोर्ट शुरू करें",
  offlineSavedDevice: "ऑफ़लाइन · डिवाइस पर सहेजा गया",
  onlineWaitingUpload: "ऑनलाइन · {count} अपलोड की प्रतीक्षा में",
  proposeNewTime: "नया समय सुझाएँ",
  acceptVisit: "विज़िट स्वीकार करें",
  viewReport: "रिपोर्ट देखें",
  editReport: "रिपोर्ट संपादित करें",
  askAdminToEdit: "इस रिपोर्ट को संपादित करने के लिए एडमिन से कहें।",
  outsideThresholds: "चिकित्सक की सीमा से बाहर, समीक्षा आवश्यक",
  disclaimerNoDiagnose: "VivoQuest किसी भी स्थिति का निदान नहीं करता।",
  savedOfflineQueued: "इस डिवाइस पर सहेजा गया, ऑनलाइन होने पर अपलोड होगा",
  goalsForVisit: "इस विज़िट के लक्ष्य",
  suppliesTitle: "सामग्री",
  saveDraft: "ड्राफ्ट सहेजें",
  draftSaved: "ड्राफ्ट डिवाइस पर सहेजा गया",
  completeVisit: "विज़िट पूर्ण करें",
  visitCompleted: "विज़िट पूर्ण",
  backToTodaysVisits: "आज की विज़िट पर लौटें",
  cantAttendVisit: "मैं इस विज़िट में नहीं जा सकती",
  cantAttendTitle: "क्या आप इस विज़िट में नहीं जा सकतीं?",
  cantAttendSubtitle: "कारण बताएं ताकि हम तुरंत दूसरी नर्स ढूंढ सकें।",
  reasonSick: "बीमारी",
  reasonEmergency: "आपातकाल",
  reasonTransport: "यातायात की समस्या",
  reasonOther: "अन्य",
  noteOptional: "टिप्पणी जोड़ें (वैकल्पिक)",
  confirmCantAttend: "पुष्टि करें और टीम को सूचित करें",
  reassignedTo: "{name} को सौंपा गया",
  alertedAdminResponsible: "हमने एडमिन को सूचित कर दिया है। विकल्प की पुष्टि होने तक आप जिम्मेदार रहेंगी।",
  assignedAsReplacement: "आपको विकल्प के रूप में सौंपा गया है",
  decline: "अस्वीकार करें",
  declineConfirmTitle: "क्या यह असाइनमेंट अस्वीकार करें?",
  declineConfirmBody: "अस्वीकार करने पर यह विज़िट टीम को वापस चली जाएगी। असाइनमेंट के 30 मिनट के भीतर उपलब्ध।",
  navigate: "नेविगेट करें",
  openAddressInMaps: "मैप्स में पता खोलें",
  patientSharingLive: "मरीज़ लाइव लोकेशन साझा कर रहा है",
  openInMaps: "मैप्स में खोलें",
  leaveAndAvailability: "छुट्टी और उपलब्धता",
  leaveAndAvailabilitySub: "अवकाश का अनुरोध करें और अपने अनुरोध देखें",
  leave48hNote: "48 घंटों के भीतर की विज़िट तुरंत फिर से सौंपी जाती हैं; बाद की विज़िट एडमिन की मंज़ूरी के बाद।",
  affectedVisitsPreview: "{count} निर्धारित विज़िट इन तारीखों में आती हैं।",
  affectedVisitsZero: "इन तारीखों में कोई निर्धारित विज़िट नहीं है।",
  startDate: "प्रारंभ तिथि (YYYY-MM-DD)",
  endDate: "अंतिम तिथि (YYYY-MM-DD)",
  leaveType: "प्रकार",
  leaveTypeLeave: "छुट्टी",
  leaveReason: "कारण",
  submitLeaveRequest: "अनुरोध भेजें",
  myLeaveRequests: "मेरे अनुरोध",
  noLeaveRequests: "अभी तक कोई छुट्टी अनुरोध नहीं भेजा गया है।",
  statusRequested: "अनुरोधित",
  statusApproved: "स्वीकृत",
  statusRejected: "अस्वीकृत",
  leaveSubmitted: "छुट्टी का अनुरोध भेजा गया",
  otherVisitsStayWithYou: "इस मरीज़ की आपकी अन्य विज़िट आपके पास ही रहेंगी।",
  findCoverNurse: "कवर नर्स ढूंढें",
  moveToAnotherDay: "दूसरे दिन ले जाएं",
  noNurseAskAdmin: "कोई नर्स उपलब्ध नहीं, एडमिन से पूछें",
  sendRequest: "अनुरोध भेजें",
  waitingForCover: "{name} की प्रतीक्षा ({time} में समाप्त)",
  pickAnotherNurse: "दूसरी नर्स चुनें",
  seenPatientBefore: "पहले इस मरीज़ को देखा है",
  visitsTodayLoad: "आज {count} विज़िट",
  noCoverCandidates: "अभी कोई योग्य कवर नर्स उपलब्ध नहीं है।",
  patientMustAcceptTime: "मरीज़ को नया समय स्वीकार करना होगा।",
  blockCriticalVisit: "गंभीर विज़िट — पुनर्निर्धारित नहीं कर सकते। कृपया कवर नर्स ढूंढें या एडमिन से पूछें।",
  blockFirstVisit: "पहली विज़िट — पुनर्निर्धारित नहीं कर सकते। कृपया कवर नर्स ढूंढें या एडमिन से पूछें।",
  blockTooFar: "2 दिनों से अधिक दूर — पुनर्निर्धारित नहीं कर सकते। कृपया कवर नर्स ढूंढें या एडमिन से पूछें।",
  sendToAdmin: "एडमिन को भेजें",
  adminInformedResponsible: "एडमिन को सूचित कर दिया गया है। किसी की पुष्टि होने तक आप जिम्मेदार रहेंगी।",
  coverRequestTitle: "कवर अनुरोध",
  coveringFor: "{name} के लिए कवर",
  coveredBy: "{name} द्वारा कवर",
  accept: "स्वीकार करें",
  expiresIn: "{time} में समाप्त",
  selectVisitsOptional: "अन्य आगामी विज़िट शामिल करें (वैकल्पिक)",
  continueBtn: "आगे बढ़ें",
  markArrived: "पहुँच गई",
  markFinished: "पूर्ण हुआ",
  savedOnDevice: "इस डिवाइस पर सहेजा गया",
  extrasStepTitle: "अतिरिक्त",
  addExtraTest: "+ अतिरिक्त जांच जोड़ें",
  addExtraItems: "+ उपयोग की गई अतिरिक्त सामग्री जोड़ें",
  handoverNoteTitle: "हैंडओवर नोट (आंतरिक)",
  resultReady: "रिपोर्ट तैयार",
  awaitingResult: "परिणाम की प्रतीक्षा",
  awaitingResultsTab: "प्रतीक्षारत परिणाम",
  addResultBtn: "परिणाम जोड़ें",
  recordedNotInterpreted: "दर्ज किया गया, व्याख्या नहीं",
  patientAgreedCost: "मरीज़ या परिवार अतिरिक्त खर्च के लिए सहमत हैं",
  extraItemsSummary: "इस विज़िट की अतिरिक्त सामग्री: ₹{amount} (एडमिन स्वीकृति आवश्यक)",
  searchPatientPlaceholder: "मरीज़ का नाम खोजें",
  overdueBadge: "विलंबित",
  woundPhotoComparison: "घाव की फ़ोटो तुलना",
  previousPhoto: "पिछली",
  latestPhoto: "नवीनतम",
  logoutQueueWarning: "{count} रिपोर्ट/इवेंट अपलोड नहीं हुए हैं। यदि आप अभी साइन आउट करती हैं तो वे खो सकते हैं।",
  staySignedIn: "साइन इन रहें",
  signOutAnyway: "फिर भी साइन आउट करें",
  callBtn: "कॉल करें",
  messageBtn: "संदेश",
  numberNotSharedUseMessage: "नंबर साझा नहीं किया गया है। संदेश का उपयोग करें।",
  cancelRequestBtn: "अनुरोध रद्द करें",
  coverAcceptedBanner: "{name} ने स्वीकार कर लिया। वे {date} को कवर करेंगी। आपकी बाकी विज़िट आपके पास ही रहेंगी।",
  coverDeclinedBanner: "{name} ने यह कवर अनुरोध अस्वीकार कर दिया। नीचे दूसरी नर्स चुनें।",
  coverExpiredBanner: "{name} को भेजा अनुरोध समाप्त हो गया। नीचे दूसरी नर्स चुनें।",
  askingYouToCover: "{name} आपसे कवर करने का अनुरोध कर रही हैं",
  colleagueAskingToCover: "एक सहकर्मी आपसे कवर करने का अनुरोध कर रही हैं",
  patientsSegment: "मरीज़",
  nursesSegment: "नर्सें",
  coverForTopic: "{date} के लिए कवर",
  coverRequestTopic: "कवर अनुरोध",
  nurseChatNotice: "अनुरोध स्वीकार होने से पहले यहाँ मरीज़ का नाम या स्वास्थ्य विवरण साझा न करें।",
  noNurseThreads: "अभी कोई नर्स चैट नहीं",
  noNurseThreadsDesc: "कवर अनुरोधों से जुड़ी सहकर्मी नर्सों की बातचीत यहाँ दिखेगी।",
  threadClosedNotice: "यह बातचीत बंद हो चुकी है।",
  nurseMessagesBanner: "केवल नर्सों के आपसी समन्वय के लिए। कवर स्वीकार होने से पहले मरीज़ का नाम या स्वास्थ्य जानकारी साझा न करें।",
  workPhoneLabel: "कार्य फ़ोन",
  workPhonePlaceholder: "जैसे +91 98200 12345",
  sharePhoneLabel: "मेरा नंबर अन्य नर्सों को दिखाएँ",
  sharePhoneDesc: "चालू होने पर, आपकी टीम की अन्य नर्सें कवर अनुरोध के दौरान आपको कॉल कर सकती हैं।",
  saveContactBtn: "संपर्क सेटिंग सहेजें",
  contactSavedMsg: "संपर्क सेटिंग सहेजी गईं।",
  nurseRoleLabel: "केयर नर्स",
  cancelCoverNeedsBackend: "लंबित कवर अनुरोध रद्द करने के लिए बैकएंड सहायता आवश्यक है।",
  phoneTeamVisibilityNotice: "यह नंबर आपकी टीम की नर्सों को दिखाई देगा।",
  workPhoneRequiredError: "मान्य 10 अंकों का भारतीय मोबाइल नंबर दर्ज करें (वैकल्पिक +91)।",
  savedToast: "सहेजा गया",
  addWorkPhoneGateTitle: "जारी रखने के लिए अपना कार्य फ़ोन जोड़ें",
  addWorkPhoneGateDesc: "विज़िट कवर के लिए टीम की नर्सें आपसे संपर्क कर सकें, इसके लिए आपका कार्य फ़ोन आवश्यक है।",
  saveAndContinueBtn: "सहेजें और जारी रखें",
  profileAndSettings: "प्रोफ़ाइल और सेटिंग्स",
  assignedPatientsMenu: "सौंपे गए मरीज़",
  syncCentreMenu: "सिंक केंद्र",
  helpPrivacyMenu: "सहायता, गोपनीयता और सुरक्षा",
  candidatePhoneMissingError: "कुछ कवर उम्मीदवारों के पास कार्य फ़ोन नहीं है और उन्हें छिपाया गया है।",
  offlineGateNotice: "आप ऑफ़लाइन प्रतीत होती हैं। अपना कार्य फ़ोन सत्यापित करने के लिए इंटरनेट से जुड़ें।",
  retryBtn: "पुनः प्रयास करें",
  saveBtn: "सहेजें",
  tabRequests: "अनुरोध",
  tabMyVisits: "मेरी विज़िट",
  tabProfile: "प्रोफ़ाइल",
  requestsTitle: "खुले अनुरोध",
  requestsSubtitle: "पहले स्वीकार करने वाले को विज़िट मिलेगी",
  noNewRequests: "अभी कोई नया अनुरोध नहीं है",
  youWillEarn: "आपकी कमाई",
  acceptRequest: "स्वीकार करें",
  notInterested: "रुचि नहीं",
  requestAlreadyTaken: "यह अनुरोध पहले ही लिया जा चुका है",
  offlineRequestsBanner: "ऑफ़लाइन · सहेजे गए अनुरोध दिख रहे हैं। स्वीकार करने के लिए इंटरनेट से जुड़ें।",
  myVisitsTitle: "मेरी विज़िट",
  staffUpcomingTab: "आगामी",
  completedVisits: "पूर्ण",
  noAssignedVisits: "अभी कोई विज़िट असाइन नहीं है।",
  whatHelpIsNeeded: "किस मदद की आवश्यकता है",
  openMap: "मैप्स में खोलें",
  messagePatient: "मरीज़ को संदेश भेजें",
  staffEarningsLabel: "आपकी कमाई",
  completeVisitBtn: "विज़िट पूर्ण करें",
  tasksCompletedLabel: "पूर्ण किए गए कार्य",
  visitNotesLabel: "विज़िट नोट्स",
  staffProfileTitle: "स्टाफ़ प्रोफ़ाइल",
  staffTypeNursing: "नर्सिंग स्टाफ़",
  staffTypeNonNursing: "नॉन-नर्सिंग केयर अटेंडेंट",
  idVerificationLabel: "आईडी सत्यापन",
  idStatusVerified: "सत्यापित",
  idStatusPending: "समीक्षा लंबित",
  idStatusRejected: "अस्वीकृत",
  idStatusUnverified: "असत्यापित",
  availabilityAndLeave: "उपलब्धता और अवकाश",
  languageLabel: "भाषा",
  signOutBtn: "साइन आउट",
};

const NURSE_MR: Partial<Record<NurseTranslationKey, string>> = {
  tabToday: "आज",
  tabPatients: "रुग्ण",
  tabTasks: "कामे",
  tabMessages: "संदेश",
  tabMore: "अधिक",
  comingSoonTitle: "पुढील टप्प्यात उपलब्ध",
  comingSoonBody: "ही नर्स स्क्रीन पुढील टप्प्यात जोडली जाईल.",
  notifications: "सूचना",
  markAllRead: "सर्व वाचले म्हणून चिन्हांकित करा",
  urgentSection: "तातडीचे",
  todaySection: "आज",
  earlierSection: "पूर्वीचे",
  noNotifications: "अद्याप कोणत्याही सूचना नाहीत",
  noNotificationsDesc: "भेटीचे प्रस्ताव, पुष्टीकरण आणि काळजी अद्यतने येथे दिसतील.",
  proposedVisitsGrouped: "{count} नवीन भेटी प्रस्तावित",
  patientAcceptedGrouped: "रुग्णांनी {count} भेटी निश्चित केल्या",
  updatesGrouped: "{count} अद्यतने",
  swipeToDismiss: "काढण्यासाठी डावीकडे स्वाइप करा",
  signOut: "लॉग आउट",
  onlineSynced: "ऑनलाइन · सर्व बदल सिंक झाले आहेत",
  offlineSyncing: "ऑफलाइन · {count} सिंकच्या प्रतीक्षेत",
  visitsLeftToday: "आज {count} भेटी बाकी आहेत. तुमचे रेकॉर्ड अद्ययावत आहेत.",
  noVisitsLeftToday: "आजच्या सर्व भेटी पूर्ण झाल्या आहेत.",
  nextVisitEyebrow: "पुढील भेट",
  prepareVisit: "भेट तयार करा",
  patientOverview: "रुग्ण माहिती",
  visitsDone: "पूर्ण भेटी",
  awaitingSync: "सिंक प्रतीक्षेत",
  openEscalations: "खुले एस्केलेशन",
  todaysVisits: "आजच्या भेटी",
  seeAll: "सर्व पहा",
  upcomingVisits: "आगामी भेटी",
  noVisitsToday: "आज कोणतीही भेट नियोजित नाही.",
  assignedPatients: "नेमलेले रुग्ण",
  searchPatientsPlaceholder: "नाव किंवा परिसराने शोधा",
  filterAll: "सर्व",
  filterToday: "आज",
  filterNeedsAttention: "लक्ष आवश्यक",
  offlineCachedPatients: "{count} सक्रिय रुग्ण रेकॉर्ड ऑफलाइन वापरासाठी जतन केले",
  noActivePatients: "सध्या कोणतेही सक्रिय रुग्ण नाहीत.",
  lastRecordedVitals: "शेवटचे नोंदवलेले व्हायटल्स",
  noVitalsRecorded: "अद्याप कोणतेही व्हायटल्स नोंदवलेले नाहीत.",
  latestCheckin: "रुग्ण चेक-इन",
  noCheckinsYet: "अद्याप कोणतेही चेक-इन नाहीत.",
  autoTranslated: "स्वयं-अनुवादित",
  showOriginal: "मूळ मजकूर पहा",
  showTranslation: "अनुवाद पहा",
  adviseDoctorBanner: "डॉक्टरांचा सल्ला आवश्यक — तातडीचे चेक-इन",
  carePlanToday: "मंजूर काळजी योजना",
  noCarePlan: "अद्याप कोणतीही मंजूर योजना नाही.",
  overviewBtn: "माहिती",
  prepareBtn: "तयार करा",
  reportsToFill: "भरायचे अहवाल",
  startReport: "अहवाल सुरू करा",
  offlineSavedDevice: "ऑफलाइन · डिव्हाइसवर जतन",
  onlineWaitingUpload: "ऑनलाइन · {count} अपलोडच्या प्रतीक्षेत",
  proposeNewTime: "नवीन वेळ सुचवा",
  acceptVisit: "भेट स्वीकारा",
  viewReport: "अहवाल पहा",
  editReport: "अहवाल संपादित करा",
  askAdminToEdit: "हा अहवाल संपादित करण्यासाठी अॅडमिनला विचारा.",
  outsideThresholds: "डॉक्टरांच्या मर्यादेबाहेर, पुनरावलोकन आवश्यक",
  disclaimerNoDiagnose: "VivoQuest कोणतेही निदान करत नाही.",
  savedOfflineQueued: "या डिव्हाइसवर जतन केले, ऑनलाइन झाल्यावर अपलोड होईल",
  goalsForVisit: "या भेटीची उद्दिष्टे",
  suppliesTitle: "साहित्य",
  saveDraft: "मसुदा जतन करा",
  draftSaved: "मसुदा डिव्हाइसवर जतन केला",
  completeVisit: "भेट पूर्ण करा",
  visitCompleted: "भेट पूर्ण झाली",
  backToTodaysVisits: "आजच्या भेटींकडे परत जा",
  cantAttendVisit: "मी या भेटीस जाऊ शकत नाही",
  cantAttendTitle: "या भेटीस जाणे शक्य नाही का?",
  cantAttendSubtitle: "कारण सांगा म्हणजे आम्ही लगेच पर्यायी परिचारिका नेमू शकू.",
  reasonSick: "आजारी",
  reasonEmergency: "तातडीची गरज",
  reasonTransport: "वाहतुकीची अडचण",
  reasonOther: "इतर",
  noteOptional: "नोंद जोडा (ऐच्छिक)",
  confirmCantAttend: "निश्चित करा आणि टीमला कळवा",
  reassignedTo: "{name} यांच्याकडे सोपवले",
  alertedAdminResponsible: "आम्ही अॅडमिनला कळवले आहे. पर्याय निश्चित होईपर्यंत तुम्ही जबाबदार राहाल.",
  assignedAsReplacement: "पर्याय म्हणून तुमच्याकडे सोपवले आहे",
  decline: "नकार द्या",
  declineConfirmTitle: "ही नेमणूक नाकारायची का?",
  declineConfirmBody: "नकार दिल्यास ही भेट टीमकडे परत जाईल. नेमणुकीनंतर 30 मिनिटांपर्यंत उपलब्ध.",
  navigate: "नेव्हिगेट करा",
  openAddressInMaps: "मॅप्समध्ये पत्ता उघडा",
  patientSharingLive: "रुग्ण थेट स्थान शेअर करत आहे",
  openInMaps: "मॅप्समध्ये उघडा",
  leaveAndAvailability: "रजा आणि उपलब्धता",
  leaveAndAvailabilitySub: "रजेची विनंती करा आणि तुमच्या विनंत्या पहा",
  leave48hNote: "48 तासांतील भेटी तात्काळ दुसऱ्यांकडे सोपवल्या जातात; नंतरच्या भेटी अॅडमिनच्या मंजुरीनंतर.",
  affectedVisitsPreview: "या तारखांमध्ये {count} नियोजित भेटी आहेत.",
  affectedVisitsZero: "या तारखांमध्ये कोणत्याही नियोजित भेटी नाहीत.",
  startDate: "सुरुवातीची तारीख (YYYY-MM-DD)",
  endDate: "शेवटची तारीख (YYYY-MM-DD)",
  leaveType: "प्रकार",
  leaveTypeLeave: "रजा",
  leaveReason: "कारण",
  submitLeaveRequest: "विनंती पाठवा",
  myLeaveRequests: "माझ्या विनंत्या",
  noLeaveRequests: "अद्याप कोणतीही रजेची विनंती पाठवलेली नाही.",
  statusRequested: "विनंती केली",
  statusApproved: "मंजूर",
  statusRejected: "नाकारली",
  leaveSubmitted: "रजेची विनंती पाठवली",
  otherVisitsStayWithYou: "या रुग्णाच्या तुमच्या इतर भेटी तुमच्याकडेच राहतील.",
  findCoverNurse: "पर्यायी परिचारिका शोधा",
  moveToAnotherDay: "दुसऱ्या दिवशी हलवा",
  noNurseAskAdmin: "कोणतीही परिचारिका उपलब्ध नाही, अॅडमिनला विचारा",
  sendRequest: "विनंती पाठवा",
  waitingForCover: "{name} यांची प्रतीक्षा ({time} मध्ये कालबाह्य)",
  pickAnotherNurse: "दुसरी परिचारिका निवडा",
  seenPatientBefore: "या रुग्णाला पूर्वी पाहिले आहे",
  visitsTodayLoad: "आज {count} भेटी",
  noCoverCandidates: "सध्या कोणतीही पात्र पर्यायी परिचारिका उपलब्ध नाही.",
  patientMustAcceptTime: "रुग्णाने नवीन वेळ स्वीकारणे आवश्यक आहे.",
  blockCriticalVisit: "गंभीर भेट — वेळ बदलता येत नाही. कृपया पर्यायी परिचारिका शोधा किंवा अॅडमिनला विचारा.",
  blockFirstVisit: "पहिली भेट — वेळ बदलता येत नाही. कृपया पर्यायी परिचारिका शोधा किंवा अॅडमिनला विचारा.",
  blockTooFar: "2 दिवसांपेक्षा जास्त दूर — वेळ बदलता येत नाही. कृपया पर्यायी परिचारिका शोधा किंवा अॅडमिनला विचारा.",
  sendToAdmin: "अॅडमिनला पाठवा",
  adminInformedResponsible: "अॅडमिनला कळवले आहे. कोणीतरी निश्चित होईपर्यंत तुम्ही जबाबदार राहाल.",
  coverRequestTitle: "पर्यायी विनंती",
  coveringFor: "{name} यांच्यासाठी पर्याय",
  coveredBy: "{name} यांनी कव्हर केले",
  accept: "स्वीकारा",
  expiresIn: "{time} मध्ये कालबाह्य",
  selectVisitsOptional: "इतर आगामी भेटी समाविष्ट करा (ऐच्छिक)",
  continueBtn: "पुढे जा",
  markArrived: "पोहोचले",
  markFinished: "भेट पूर्ण",
  savedOnDevice: "या डिव्हाइसवर जतन केले",
  extrasStepTitle: "अतिरिक्त",
  addExtraTest: "+ अतिरिक्त चाचणी जोडा",
  addExtraItems: "+ वापरलेले अतिरिक्त साहित्य जोडा",
  handoverNoteTitle: "हँडओव्हर नोंद (अंतर्गत)",
  resultReady: "निकाल तयार",
  awaitingResult: "निकालाची प्रतीक्षा",
  awaitingResultsTab: "प्रलंबित निकाल",
  addResultBtn: "निकाल जोडा",
  recordedNotInterpreted: "नोंदवले, विश्लेषण नाही",
  patientAgreedCost: "रुग्ण किंवा कुटुंब अतिरिक्त खर्चास सहमत आहेत",
  extraItemsSummary: "या भेटीचे अतिरिक्त साहित्य: ₹{amount} (अॅडमिन मंजुरी आवश्यक)",
  searchPatientPlaceholder: "रुग्णाचे नाव शोधा",
  overdueBadge: "मुदत संपली",
  woundPhotoComparison: "जखमेच्या फोटोची तुलना",
  previousPhoto: "मागील",
  latestPhoto: "नवीनतम",
  logoutQueueWarning: "{count} अहवाल/नोंदी अपलोड झालेल्या नाहीत. तुम्ही आत्ता साइन आउट केल्यास त्या नष्ट होऊ शकतात.",
  staySignedIn: "साइन इन रहा",
  signOutAnyway: "तरीही साइन आउट करा",
  callBtn: "कॉल करा",
  messageBtn: "संदेश",
  numberNotSharedUseMessage: "क्रमांक शेअर केलेला नाही. संदेश वापरा.",
  cancelRequestBtn: "विनंती रद्द करा",
  coverAcceptedBanner: "{name} यांनी स्वीकारले. त्या {date} रोजी कव्हर करतील. तुमच्या इतर भेटी तुमच्याकडेच राहतील.",
  coverDeclinedBanner: "{name} यांनी ही कव्हर विनंती नाकारली. खाली दुसरी परिचारिका निवडा.",
  coverExpiredBanner: "{name} यांना पाठवलेली विनंती कालबाह्य झाली. खाली दुसरी परिचारिका निवडा.",
  askingYouToCover: "{name} तुम्हाला कव्हर करण्याची विनंती करत आहेत",
  colleagueAskingToCover: "एक सहकारी तुम्हाला कव्हर करण्याची विनंती करत आहेत",
  patientsSegment: "रुग्ण",
  nursesSegment: "परिचारिका",
  coverForTopic: "{date} साठी कव्हर",
  coverRequestTopic: "कव्हर विनंती",
  nurseChatNotice: "विनंती स्वीकारण्यापूर्वी येथे रुग्णाचे नाव किंवा आरोग्य तपशील शेअर करू नका.",
  noNurseThreads: "अद्याप कोणत्याही परिचारिका चॅट नाहीत",
  noNurseThreadsDesc: "कव्हर विनंत्यांशी संबंधित सहकारी परिचारिकांशी संवाद येथे दिसेल.",
  threadClosedNotice: "हा संवाद बंद झाला आहे.",
  nurseMessagesBanner: "फक्त परिचारिकांमधील समन्वयासाठी. कव्हर स्वीकारण्यापूर्वी रुग्णाचे नाव किंवा आरोग्य माहिती शेअर करू नका.",
  workPhoneLabel: "कामाचा फोन",
  workPhonePlaceholder: "उदा. +91 98200 12345",
  sharePhoneLabel: "माझा क्रमांक इतर परिचारिकांना दाखवा",
  sharePhoneDesc: "चालू असल्यास, तुमच्या टीममधील इतर परिचारिका कव्हर विनंतीदरम्यान तुम्हाला कॉल करू शकतात.",
  saveContactBtn: "संपर्क सेटिंग्ज जतन करा",
  contactSavedMsg: "संपर्क सेटिंग्ज जतन केल्या.",
  nurseRoleLabel: "केअर नर्स",
  cancelCoverNeedsBackend: "प्रलंबित कव्हर विनंती रद्द करण्यासाठी बॅकएंड सहाय्य आवश्यक आहे.",
  phoneTeamVisibilityNotice: "हा क्रमांक तुमच्या टीममधील परिचारिकांना दिसेल.",
  workPhoneRequiredError: "वैध १० अंकी भारतीय मोबाईल क्रमांक टाका (ऐच्छिक +91).",
  savedToast: "जतन केले",
  addWorkPhoneGateTitle: "पुढे जाण्यासाठी तुमचा कामाचा फोन जोडा",
  addWorkPhoneGateDesc: "भेटीच्या कव्हरसाठी टीममधील परिचारिका तुमच्याशी संपर्क साधू शकतील म्हणून तुमचा कामाचा फोन आवश्यक आहे.",
  saveAndContinueBtn: "जतन करा आणि पुढे जा",
  profileAndSettings: "प्रोफाइल आणि सेटिंग्ज",
  assignedPatientsMenu: "नेमलेले रुग्ण",
  syncCentreMenu: "सिंक केंद्र",
  helpPrivacyMenu: "मदत, गोपनीयता आणि सुरक्षा",
  candidatePhoneMissingError: "काही कव्हर उमेदवारांकडे कामाचा फोन नसल्याने ते लपवले आहेत.",
  offlineGateNotice: "तुम्ही ऑफलाइन दिसत आहात. तुमचा कामाचा फोन तपासण्यासाठी इंटरनेटशी कनेक्ट करा.",
  retryBtn: "पुन्हा प्रयत्न करा",
  saveBtn: "जतन करा",
  tabRequests: "विनंत्या",
  tabMyVisits: "माझ्या भेटी",
  tabProfile: "प्रोफाइल",
  requestsTitle: "खुल्या विनंत्या",
  requestsSubtitle: "प्रथम स्वीकारणाऱ्याला भेट मिळेल",
  noNewRequests: "सध्या कोणत्याही नवीन विनंत्या नाहीत",
  youWillEarn: "तुमची कमाई",
  acceptRequest: "स्वीकारा",
  notInterested: "स्वारस्य नाही",
  requestAlreadyTaken: "ही विनंती आधीच स्वीकारली गेली आहे",
  offlineRequestsBanner: "ऑफलाइन · जतन केलेल्या विनंत्या दिसत आहेत. स्वीकारण्यासाठी इंटरनेटशी कनेक्ट करा.",
  myVisitsTitle: "माझ्या भेटी",
  staffUpcomingTab: "आगामी",
  completedVisits: "पूर्ण",
  noAssignedVisits: "अद्याप कोणतीही भेट नेमलेली नाही.",
  whatHelpIsNeeded: "कोणत्या मदतीची गरज आहे",
  openMap: "मॅप्समध्ये उघडा",
  messagePatient: "रुग्णाला संदेश पाठवा",
  staffEarningsLabel: "तुमची कमाई",
  completeVisitBtn: "भेट पूर्ण करा",
  tasksCompletedLabel: "पूर्ण केलेली कामे",
  visitNotesLabel: "भेटीच्या नोंदी",
  staffProfileTitle: "स्टाफ प्रोफाइल",
  staffTypeNursing: "नर्सिंग स्टाफ",
  staffTypeNonNursing: "नॉन-नर्सिंग केअर अटेंडंट",
  idVerificationLabel: "ओळखपत्र पडताळणी",
  idStatusVerified: "पडताळलेले",
  idStatusPending: "तपासणी प्रलंबित",
  idStatusRejected: "नाकारलेले",
  idStatusUnverified: "पडताळलेले नाही",
  availabilityAndLeave: "उपलब्धता आणि रजा",
  languageLabel: "भाषा",
  signOutBtn: "साइन आउट",
};

const NURSE_STRINGS: Record<AppLang, Partial<Record<NurseTranslationKey, string>>> = {
  en: NURSE_EN,
  hi: NURSE_HI,
  mr: NURSE_MR,
};

export function getNurseStr(
  lang: AppLang,
  key: NurseTranslationKey,
  params?: Record<string, string | number>
): string {
  let raw = NURSE_STRINGS[lang]?.[key] || NURSE_EN[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      raw = raw.replace(`{${k}}`, String(v));
    }
  }
  return raw;
}

const INSURANCE_NOTIF_STRINGS: Record<AppLang, Record<string, string>> = {
  en: {
    notifTabAll: "All",
    notifTabInsurance: "Insurance",
    notifTabUnread: "Unread",
    notifViewDetails: "View Details",
    notifReadLabel: "Read",
    notifUnreadLabel: "Unread",
    notifLoadMore: "Load More",
    notifEmptyInsurance: "No insurance notifications yet.",
    notifUpdating: "Updating...",
    prefInsuranceInApp: "Insurance In-App Alerts",
    prefInsuranceEmail: "Insurance Email Updates",
    prefInsurancePush: "Insurance Push Notifications",
    insNotifPolicyAddedTitle: "Insurance Policy Added",
    insNotifPolicyAddedBody: "Your insurance policy has been submitted to VivoQuest for verification.",
    insNotifPolicyReviewTitle: "Insurance Policy Under Review",
    insNotifPolicyReviewBody: "Your insurance policy is currently being reviewed by our team.",
    insNotifPolicyVerifiedTitle: "Insurance Policy Verified",
    insNotifPolicyVerifiedBody: "Your submitted insurance policy has been verified by VivoQuest.",
    insNotifPolicyRejectedTitle: "Insurance Policy Needs Attention",
    insNotifPolicyRejectedBody: "Your submitted insurance policy could not be verified. Please review the details.",
    insNotifPolicyExpiringTitle: "Insurance Policy Expiring Soon",
    insNotifPolicyExpiringBody: "Your registered insurance policy is approaching its expiry date.",
    insNotifPolicyExpiredTitle: "Insurance Policy Expired",
    insNotifPolicyExpiredBody: "Your registered insurance policy has reached its expiry date.",
    insNotifConsentWithdrawnTitle: "Insurance Consent Withdrawn",
    insNotifConsentWithdrawnBody: "Your insurance assistance consent withdrawal has been recorded.",
    insNotifDocUploadedTitle: "Insurance Document Uploaded",
    insNotifDocUploadedBody: "Your insurance document has been received for verification.",
    insNotifDocsVerifiedTitle: "Insurance Documents Verified",
    insNotifDocsVerifiedBody: "Your submitted insurance documents have been verified by VivoQuest.",
    insNotifDocRejectedTitle: "Insurance Document Needs Correction",
    insNotifDocRejectedBody: "One or more insurance documents could not be verified. Please check Insurance Assist.",
    insNotifAdditionalDocsTitle: "Additional Documents Required",
    insNotifAdditionalDocsBody: "Please review the requested documents and upload them to continue your insurance claim.",
    insNotifDocResubmittedTitle: "Requested Document Resubmitted",
    insNotifDocResubmittedBody: "Your updated insurance document has been submitted for verification.",
    insNotifClaimCreatedTitle: "Insurance Claim Created",
    insNotifClaimCreatedBody: "Your insurance claim {claim_number} has been created and queued for document review.",
    insNotifClaimReadyTitle: "Claim Package Ready",
    insNotifClaimReadyBody: "Your insurance claim {claim_number} package is ready for insurer submission.",
    insNotifClaimSubmittedTitle: "Insurance Claim Submitted",
    insNotifClaimSubmittedBody: "Your insurance claim has been submitted to your insurer. You can track its status in Insurance Assist.",
    insNotifClaimUnderReviewTitle: "Claim Under Insurer Review",
    insNotifClaimUnderReviewBody: "Your insurance claim {claim_number} is currently under review by your insurer.",
    insNotifClaimQueryTitle: "Insurer Query Received",
    insNotifClaimQueryBody: "Your insurer has raised a query on claim {claim_number}. Please review the details.",
    insNotifClaimInfoSubmittedTitle: "Additional Claim Information Submitted",
    insNotifClaimInfoSubmittedBody: "Your response for claim {claim_number} has been sent to the insurer.",
    insNotifClaimApprovedTitle: "Insurance Claim Approved",
    insNotifClaimApprovedBody: "Your insurer has approved your claim. Settlement is awaited.",
    insNotifClaimPartialTitle: "Insurance Claim Partially Approved",
    insNotifClaimPartialBody: "Your insurer has approved part of your claim. Please review your claim details.",
    insNotifClaimRejectedTitle: "Insurance Claim Update",
    insNotifClaimRejectedBody: "Your insurer has declined your claim. Please review the details and contact support if needed.",
    insNotifClaimWithdrawnTitle: "Insurance Claim Withdrawn",
    insNotifClaimWithdrawnBody: "Your insurance claim {claim_number} has been withdrawn.",
    insNotifClaimClosedTitle: "Insurance Claim Closed",
    insNotifClaimClosedBody: "Your insurance claim {claim_number} has been closed.",
    insNotifSettlementRecordedTitle: "Insurance Settlement Update",
    insNotifSettlementRecordedBody: "Settlement information has been recorded and is awaiting verification.",
    insNotifSettlementVerifiedTitle: "Insurance Settlement Verified",
    insNotifSettlementVerifiedBody: "Your insurance settlement has been verified. Any eligible refund will follow the applicable approval process.",
    insNotifSettlementPartialTitle: "Partial Insurance Settlement Verified",
    insNotifSettlementPartialBody: "A partial insurance settlement has been verified. Any eligible refund will follow the applicable approval process.",
    insNotifDirectSettlementTitle: "Insurance Settlement Update",
    insNotifDirectSettlementBody: "Your insurer has recorded a settlement directly to you. VivoQuest will not issue an additional refund for the same settlement.",
    insNotifRefundApprovedTitle: "Insurance Refund Approved",
    insNotifRefundApprovedBody: "Your eligible insurance refund has been approved for processing.",
    insNotifRefundInitiatedTitle: "Insurance Refund Initiated",
    insNotifRefundInitiatedBody: "Your eligible insurance refund has been initiated. You can track its progress in Payments and Refunds.",
    insNotifRefundProcessingTitle: "Insurance Refund Processing",
    insNotifRefundProcessingBody: "Your eligible insurance refund is currently being processed by the payment gateway.",
    insNotifRefundProcessedTitle: "Insurance Refund Processed",
    insNotifRefundProcessedBody: "Your insurance refund has been processed by the payment gateway. Bank credit may take additional time.",
    insNotifRefundFailedTitle: "Insurance Refund Update",
    insNotifRefundFailedBody: "Your refund could not be completed automatically. VivoQuest is reviewing it and will update you.",
    insNotifRefundReconTitle: "Insurance Refund Update",
    insNotifRefundReconBody: "Your refund requires additional verification. VivoQuest will update you when its status is confirmed.",
    docSecUploaded: "Document uploaded",
    docSecScanning: "Security check in progress",
    docSecClean: "Document ready for verification",
    docSecFailed: "Document could not be processed. Please upload a new document.",
  },
  hi: {
    notifTabAll: "सभी",
    notifTabInsurance: "बीमा",
    notifTabUnread: "अपठित",
    notifViewDetails: "विवरण देखें",
    notifReadLabel: "पढ़ा गया",
    notifUnreadLabel: "अपठित",
    notifLoadMore: "और लोड करें",
    notifEmptyInsurance: "अभी तक कोई बीमा सूचना नहीं है।",
    notifUpdating: "अपडेट हो रहा है...",
    prefInsuranceInApp: "बीमा इन-ऐप अलर्ट",
    prefInsuranceEmail: "बीमा ईमेल अपडेट",
    prefInsurancePush: "बीमा पुश सूचनाएं",
    insNotifPolicyAddedTitle: "बीमा पॉलिसी जोड़ी गई",
    insNotifPolicyAddedBody: "आपकी बीमा पॉलिसी सत्यापन के लिए VivoQuest को सबमिट कर दी गई है।",
    insNotifPolicyVerifiedTitle: "बीमा पॉलिसी सत्यापित",
    insNotifPolicyVerifiedBody: "आपकी सबमिट की गई बीमा पॉलिसी VivoQuest द्वारा सत्यापित कर दी गई है।",
    insNotifDocsVerifiedTitle: "बीमा दस्तावेज़ सत्यापित",
    insNotifDocsVerifiedBody: "आपके सबमिट किए गए बीमा दस्तावेज़ VivoQuest द्वारा सत्यापित कर दिए गए हैं।",
    insNotifAdditionalDocsTitle: "अतिरिक्त दस्तावेज़ आवश्यक हैं",
    insNotifAdditionalDocsBody: "कृपया मांगे गए दस्तावेज़ देखें और अपना बीमा दावा जारी रखने के लिए अपलोड करें।",
    insNotifClaimSubmittedTitle: "बीमा दावा सबमिट किया गया",
    insNotifClaimSubmittedBody: "आपका बीमा दावा आपकी बीमा कंपनी को सबमिट कर दिया गया है। आप Insurance Assist में स्थिति देख सकते हैं।",
    insNotifClaimApprovedTitle: "बीमा दावा स्वीकृत",
    insNotifClaimApprovedBody: "आपकी बीमा कंपनी ने आपका दावा स्वीकृत कर दिया है। भुगतान प्राप्त होना बाकी है।",
    insNotifClaimPartialTitle: "बीमा दावा आंशिक रूप से स्वीकृत",
    insNotifClaimPartialBody: "आपकी बीमा कंपनी ने आपके दावे का एक हिस्सा स्वीकृत किया है। कृपया अपने दावे का विवरण देखें।",
    insNotifClaimRejectedTitle: "बीमा दावा अपडेट",
    insNotifClaimRejectedBody: "आपकी बीमा कंपनी ने आपका दावा अस्वीकार कर दिया है। कृपया विवरण देखें और आवश्यकता होने पर सहायता से संपर्क करें।",
    insNotifSettlementRecordedTitle: "बीमा निपटान अपडेट",
    insNotifSettlementRecordedBody: "निपटान की जानकारी दर्ज की गई है और सत्यापन की प्रतीक्षा है।",
    insNotifSettlementVerifiedTitle: "बीमा निपटान सत्यापित",
    insNotifSettlementVerifiedBody: "आपका बीमा निपटान सत्यापित हो गया है। कोई भी पात्र रिफंड लागू अनुमोदन प्रक्रिया के अनुसार होगा।",
    insNotifDirectSettlementTitle: "बीमा निपटान अपडेट",
    insNotifDirectSettlementBody: "आपकी बीमा कंपनी ने सीधे आपको भुगतान दर्ज किया है। VivoQuest उसी निपटान के लिए अतिरिक्त रिफंड जारी नहीं करेगा।",
    insNotifRefundInitiatedTitle: "बीमा रिफंड शुरू किया गया",
    insNotifRefundInitiatedBody: "आपका पात्र बीमा रिफंड शुरू कर दिया गया है। आप Payments and Refunds में प्रगति देख सकते हैं।",
    insNotifRefundProcessedTitle: "बीमा रिफंड प्रोसेस हो गया",
    insNotifRefundProcessedBody: "पेमेंट गेटवे द्वारा आपका बीमा रिफंड प्रोसेस कर दिया गया है। बैंक खाते में जमा होने में अतिरिक्त समय लग सकता है।",
    insNotifRefundReconTitle: "बीमा रिफंड अपडेट",
    insNotifRefundReconBody: "आपके रिफंड के लिए अतिरिक्त सत्यापन आवश्यक है। स्थिति की पुष्टि होने पर VivoQuest आपको अपडेट करेगा।",
    docSecUploaded: "दस्तावेज़ अपलोड हुआ",
    docSecScanning: "सुरक्षा जांच जारी है",
    docSecClean: "दस्तावेज़ सत्यापन के लिए तैयार है",
    docSecFailed: "दस्तावेज़ संसाधित नहीं हो सका। कृपया नया दस्तावेज़ अपलोड करें।",
  },
  mr: {
    notifTabAll: "सर्व",
    notifTabInsurance: "विमा",
    notifTabUnread: "न वाचलेले",
    notifViewDetails: "तपशील पहा",
    notifReadLabel: "वाचले",
    notifUnreadLabel: "न वाचलेले",
    notifLoadMore: "अधिक लोड करा",
    notifEmptyInsurance: "अद्याप कोणतीही विमा सूचना नाही.",
    notifUpdating: "अपडेट होत आहे...",
    prefInsuranceInApp: "विमा इन-अॅप सूचना",
    prefInsuranceEmail: "विमा ईमेल अपडेट्स",
    prefInsurancePush: "विमा पुश सूचना",
    insNotifPolicyAddedTitle: "विमा पॉलिसी जोडली",
    insNotifPolicyAddedBody: "तुमची विमा पॉलिसी पडताळणीसाठी VivoQuest कडे सादर करण्यात आली आहे.",
    insNotifPolicyVerifiedTitle: "विमा पॉलिसी पडताळणी पूर्ण",
    insNotifPolicyVerifiedBody: "तुमची सादर केलेली विमा पॉलिसी VivoQuest ने पडताळली आहे.",
    insNotifDocsVerifiedTitle: "विमा दस्तऐवज पडताळणी पूर्ण",
    insNotifDocsVerifiedBody: "तुमचे सादर केलेले विमा दस्तऐवज VivoQuest ने पडताळले आहेत.",
    insNotifAdditionalDocsTitle: "अतिरिक्त दस्तऐवज आवश्यक आहेत",
    insNotifAdditionalDocsBody: "कृपया मागितलेले दस्तऐवज तपासा आणि तुमचा विमा दावा पुढे नेण्यासाठी अपलोड करा.",
    insNotifClaimSubmittedTitle: "विमा दावा सादर केला",
    insNotifClaimSubmittedBody: "तुमचा विमा दावा तुमच्या विमा कंपनीकडे सादर केला आहे. तुम्ही विमा सहाय्यमध्ये स्थिती पाहू शकता.",
    insNotifClaimApprovedTitle: "विमा दावा मंजूर",
    insNotifClaimApprovedBody: "तुमच्या विमा कंपनीने तुमचा दावा मंजूर केला आहे. विम्याची रक्कम मिळणे अद्याप बाकी आहे.",
    insNotifClaimPartialTitle: "विमा दावा अंशतः मंजूर",
    insNotifClaimPartialBody: "तुमच्या विमा कंपनीने तुमच्या दाव्याचा काही भाग मंजूर केला आहे. कृपया दाव्याचा तपशील पहा.",
    insNotifClaimRejectedTitle: "विमा दावा अपडेट",
    insNotifClaimRejectedBody: "तुमच्या विमा कंपनीने तुमचा दावा नाकारला आहे. कृपया तपशील पहा आणि गरज असल्यास मदतीशी संपर्क साधा.",
    insNotifSettlementRecordedTitle: "विमा सेटलमेंट अपडेट",
    insNotifSettlementRecordedBody: "सेटलमेंटची माहिती नोंदवली आहे आणि पडताळणी प्रलंबित आहे.",
    insNotifSettlementVerifiedTitle: "विमा सेटलमेंट पडताळणी पूर्ण",
    insNotifSettlementVerifiedBody: "तुमचे विमा सेटलमेंट पडताळले गेले आहे. पात्र परतावा लागू मंजुरी प्रक्रियेनुसार दिला जाईल.",
    insNotifDirectSettlementTitle: "विमा सेटलमेंट अपडेट",
    insNotifDirectSettlementBody: "तुमच्या विमा कंपनीने थेट तुम्हाला पेमेंट नोंदवले आहे. VivoQuest त्याच सेटलमेंटसाठी अतिरिक्त परतावा देणार नाही.",
    insNotifRefundInitiatedTitle: "विमा परतावा सुरू केला",
    insNotifRefundInitiatedBody: "तुमचा पात्र विमा परतावा सुरू करण्यात आला आहे. तुम्ही पेमेंट आणि परतावा मध्ये प्रगती पाहू शकता.",
    insNotifRefundProcessedTitle: "विमा परतावा प्रक्रिया पूर्ण",
    insNotifRefundProcessedBody: "पेमेंट गेटवेद्वारे तुमचा विमा परतावा पूर्ण झाला आहे. बँक खात्यात जमा होण्यासाठी अतिरिक्त वेळ लागू शकतो.",
    insNotifRefundReconTitle: "विमा परतावा अपडेट",
    insNotifRefundReconBody: "तुमच्या परताव्यासाठी अतिरिक्त पडताळणी आवश्यक आहे. स्थिती निश्चित झाल्यावर VivoQuest तुम्हाला कळवेल.",
    docSecUploaded: "दस्तऐवज अपलोड झाला",
    docSecScanning: "सुरक्षा तपासणी सुरू आहे",
    docSecClean: "दस्तऐवज पडताळणीसाठी तयार आहे",
    docSecFailed: "दस्तऐवज प्रक्रिया होऊ शकली नाही. कृपया नवीन दस्तऐवज अपलोड करा.",
  },
};

export function getInsuranceNotifStr(
  lang: AppLang,
  key: string,
  params?: Record<string, any>,
  fallback?: string
): string {
  let raw = INSURANCE_NOTIF_STRINGS[lang]?.[key] || INSURANCE_NOTIF_STRINGS.en[key] || fallback || "";
  if (params && raw) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) {
        raw = raw.replace(`{${k}}`, String(v));
      }
    }
  }
  return raw;
}
