export type AppLang = "en" | "mr";

export const STRINGS: Record<
  AppLang,
  {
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
  }
> = {
  en: {
    chip: "मर",
    goodMorning: "Good morning",
    goodAfternoon: "Good afternoon",
    goodEvening: "Good evening",
    todaysCare: "Today's Care",
    nextVisit: "Next Nurse Visit",
    lastVisit: "Last Visit",
    quickActions: "Quick Actions",
    careTeam: "Care Team",
    healthAlerts: "Health Alerts",
    latestReport: "Latest Medical Report",
    allDoneToday: "100% Completed today",
    markTaken: "Mark Taken",
    message: "Message",
    reports: "Reports",
    myPlan: "Care Plan",
    visits: "Visits",
    family: "Family",
    alerts: "Alerts",
  },
  mr: {
    chip: "EN",
    goodMorning: "शुभ सकाळ",
    goodAfternoon: "शुभ दुपार",
    goodEvening: "शुभ संध्याकाळ",
    todaysCare: "आजची काळजी",
    nextVisit: "पुढील नर्स भेट",
    lastVisit: "मागील भेट",
    quickActions: "त्वरित सेवा",
    careTeam: "काळजी पथक",
    healthAlerts: "आरोग्य सूचना",
    latestReport: "ताजा वैद्यकीय अहवाल",
    allDoneToday: "आजची सर्व कामे १००% पूर्ण",
    markTaken: "घेतले",
    message: "संदेश",
    reports: "अहवाल",
    myPlan: "उपचार योजना",
    visits: "भेटी",
    family: "कुटुंब",
    alerts: "सूचना",
  },
};
