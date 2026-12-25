export interface ServiceBenefitCard {
  title: string;
  titleMr: string;
  desc: string;
  descMr: string;
}

export interface ServiceScenario {
  tag: string;
  tagMr: string;
  title: string;
  titleMr: string;
  desc: string;
  descMr: string;
}

export interface ServiceFlowStep {
  step: string;
  title: string;
  titleMr: string;
  desc: string;
  descMr: string;
}

export interface ServiceFaq {
  q: string;
  qMr: string;
  a: string;
  aMr: string;
}

export interface ServiceCatalogItem {
  slug: string;
  image: string;
  cardTag: string;
  cardTagMr: string;
  title: string;
  titleMr: string;
  shortDesc: string;
  shortDescMr: string;
  hasSubOption?: boolean;
  subOptions?: readonly ["Nursing", "Non-nursing"];
  heroEyebrow: string;
  heroEyebrowMr: string;
  heroHeadline: string;
  heroHeadlineMr: string;
  heroSummary: string;
  heroSummaryMr: string;
  whatItIs: string;
  whatItIsMr: string;
  keyBenefits: ServiceBenefitCard[];
  scenarios: ServiceScenario[];
  careFlow: ServiceFlowStep[];
  whoItIsFor: string;
  whoItIsForMr: string;
  included: string[];
  includedMr: string[];
  faqs: ServiceFaq[];
  /** Draft copy pending founder review */
  copyNeedsApproval?: boolean;
}

export const ACTIVE_HOMECARE_SERVICES: ServiceCatalogItem[] = [
  {
    slug: "elder-care",
    image: "/images/services/elder-care.jpg",
    cardTag: "Senior Support",
    cardTagMr: "ज्येष्ठ आधार",
    title: "Elder care",
    titleMr: "वृद्ध सेवा (Elder care)",
    shortDesc: "Compassionate daytime or full-time support for seniors—covering meals, safe walking, medicine reminders, and warm companionship.",
    shortDescMr: "ज्येष्ठांसाठी घरीच जेवण, चालणे, औषधांची आठवण आणि आपुलकीची सोबत देणारी विश्वासार्ह सेवा.",
    heroEyebrow: "CARE AT HOME · ELDER CARE",
    heroEyebrowMr: "घरीच सेवा · वृद्ध सेवा",
    heroHeadline: "Compassionate Elder Care at Home",
    heroHeadlineMr: "घरीच ज्येष्ठांसाठी प्रेमळ व विश्वासार्ह सेवा",
    heroSummary:
      "Give your aging parents dependable daily support, warm companionship, and watchful health monitoring in the comfort of their own home—so they stay safe, independent, and happy.",
    heroSummaryMr:
      "तुमच्या आई-वडिलांना त्यांच्या स्वतःच्या घरात सुरक्षित, आनंदी आणि स्वावलंबी राहण्यासाठी दैनंदिन मदत, प्रेमळ सोबत आणि आरोग्यावर नियमित लक्ष देणारी विश्वासार्ह सेवा.",
    whatItIs:
      "Elder care at home combines trained caregiving with respectful companionship. Whether your parents live alone or with working family members, a verified VivoQuest caregiver supports their daily routine, nutrition, medication adherence, and mobility while keeping you updated digitally.",
    whatItIsMr:
      "घरगुती वृद्ध सेवा म्हणजे प्रशिक्षित काळजीवाहकाद्वारे आदराने दिलेली दैनंदिन मदत आणि सोबत. तुमचे आई-वडील एकटे राहत असोत किंवा कुटुंबासोबत, आमचे पडताळलेले केअरगिव्हर जेवण, औषधे, चालणे आणि सुरक्षिततेची काळजी घेतात व तुम्हाला डिजिटल अपडेट देतात.",
    keyBenefits: [
      {
        title: "Daily Assistance with Dignity",
        titleMr: "आदराने दैनंदिन मदत",
        desc: "Respectful help with morning routines, meals, hydration, and safe indoor walking without rushing.",
        descMr: "सकाळची कामे, जेवण, पाणी आणि घरात सुरक्षित चालण्यासाठी शांत व आदराने मदत.",
      },
      {
        title: "Continuous Wellness Monitoring",
        titleMr: "आरोग्यावर सतत लक्ष",
        desc: "Timely medication reminders, routine comfort checks, and early alerts if anything feels off.",
        descMr: "वेळेवर औषधांची आठवण, दैनंदिन तपासणी आणि काही बदल जाणवल्यास त्वरित सूचना.",
      },
      {
        title: "Warm Companionship at Home",
        titleMr: "घरीच आपुलकीची सोबत",
        desc: "Meaningful conversation, reading, light walks, and emotional reassurance in familiar surroundings.",
        descMr: "ओळखीच्या वातावरणात गप्पा, वाचन, हलका फेरफटका आणि मानसिक आधार.",
      },
    ],
    scenarios: [
      {
        tag: "Working Families",
        tagMr: "नोकरी करणारे कुटुंब",
        title: "Daytime supervision while you are at work",
        titleMr: "तुम्ही कामावर असताना दिवसाची पूर्ण काळजी",
        desc: "A verified caregiver arrives at your preferred morning hour, assists with breakfast, medicines, and lunch, and shares a visit summary before you return.",
        descMr: "पडताळलेला केअरगिव्हर सकाळी ठरलेल्या वेळी येतो, नाश्ता, औषधे व दुपारच्या जेवणाची मदत करतो आणि संध्याकाळी अपडेट देतो.",
      },
      {
        tag: "Living Alone",
        tagMr: "एकटे राहणारे ज्येष्ठ",
        title: "Support for seniors whose children live in another city",
        titleMr: "मुले बाहेरगावी असलेल्या ज्येष्ठांसाठी आधार",
        desc: "Regular wellness check-ins, fall-prevention support, and WhatsApp/app updates keep distant family members informed and stress-free.",
        descMr: "नियमित तब्येतीची चौकशी, पडण्यापासून संरक्षण आणि WhatsApp/अ‍ॅपद्वारे दूर असलेल्या मुलांना सतत माहिती.",
      },
      {
        tag: "Memory & Mobility",
        tagMr: "स्मृती आणि हालचाल",
        title: "Gentle routine care for mild memory or mobility decline",
        titleMr: "हळुवार स्मृती किंवा चालण्याच्या अडचणीत मदत",
        desc: "Structured daily schedules, patient communication, and steady assistance during transfers from bed to chair.",
        descMr: "नियमित वेळापत्रक, संयमी संवाद आणि बेडवरून खुर्चीवर बसताना सुरक्षित आधार.",
      },
    ],
    careFlow: [
      {
        step: "01",
        title: "Share your parent's routine",
        titleMr: "गरज आणि वेळापत्रक सांगा",
        desc: "Tell us their age, mobility level, language preference, and preferred hours via a quick callback.",
        descMr: "कॉलद्वारे ज्येष्ठांचे वय, हालचालीची स्थिती, भाषा आणि वेळेची पसंती सांगा.",
      },
      {
        step: "02",
        title: "Caregiver matching",
        titleMr: "योग्य केअरगिव्हरची निवड",
        desc: "We match a background-verified, trained caregiver suited to your family's language and care needs.",
        descMr: "तुमच्या भाषा व गरजेनुसार पार्श्वभूमी पडताळलेला प्रशिक्षित केअरगिव्हर नेमला जातो.",
      },
      {
        step: "03",
        title: "Guided home start",
        titleMr: "घरी सेवेची सुरुवात",
        desc: "The caregiver begins on schedule with a clear daily checklist covering meals, medicines, and mobility.",
        descMr: "जेवण, औषधे आणि हालचालींच्या स्पष्ट चेकलिस्टसह घरी सेवा सुरू होते.",
      },
      {
        step: "04",
        title: "Daily family updates",
        titleMr: "कुटुंबाला नियमित अपडेट्स",
        desc: "Receive simple digital check-in notes and care coordinator support whenever schedules need adjusting.",
        descMr: "दररोजचे अपडेट्स मिळवा आणि वेळापत्रकात बदल हवा असल्यास आमची टीम मदत करते.",
      },
    ],
    whoItIsFor:
      "Seniors living alone or with working families who need dependable daytime, overnight, or full-time support at home.",
    whoItIsForMr:
      "घरी एकट्या राहणाऱ्या किंवा कुटुंबासोबत असलेल्या ज्येष्ठ नागरिकांसाठी विश्वासार्ह दैनंदिन मदत.",
    included: [
      "Help with daily routines, meals, walking, and gentle companionship",
      "Timely medication reminders and hydration tracking",
      "Verified caregiver matched to your preferred language and schedule",
      "Fall-prevention assistance and safe indoor mobility support",
      "Digital visit updates shared with family members",
    ],
    includedMr: [
      "दैनंदिन कामे, जेवण, चालणे आणि सोबतीसाठी मदत",
      "वेळेवर औषधांची आठवण आणि पाण्याचे प्रमाण पाहणे",
      "पसंतीची भाषा आणि वेळेनुसार पडताळलेला सेवक",
      "पडण्यापासून सुरक्षिततेसाठी चालण्यात मदत",
      "कुटुंबासोबत डिजिटल अपडेट्स शेअर",
    ],
    faqs: [
      {
        q: "Can we choose a male or female caregiver who speaks Marathi or Hindi?",
        qMr: "मराठी किंवा हिंदी बोलणारे महिला/पुरुष केअरगिव्हर निवडता येतात का?",
        a: "Yes. During the care consultation call, you can specify gender and language preferences, and we match accordingly.",
        aMr: "होय. केअर कॉल दरम्यान तुम्ही भाषा आणि महिला/पुरुष केअरगिव्हरची पसंती सांगू शकता.",
      },
      {
        q: "Are caregivers background-verified?",
        qMr: "केअरगिव्हरची पार्श्वभूमी तपासलेली असते का?",
        a: "Every VivoQuest caregiver undergoes identity verification, address checks, and clinical/soft-skill screening before deployment.",
        aMr: "प्रत्येक केअरगिव्हरची ओळख, पत्ता आणि प्रशिक्षण तपासणी केल्यानंतरच नेमणूक केली जाते.",
      },
      {
        q: "Can I book for a few hours a day or full-time?",
        qMr: "दिवसातील काही तासांसाठी किंवा पूर्ण वेळेसाठी बुक करता येते का?",
        a: "Yes, we offer flexible 4-hour, 8-hour, 12-hour, and 24-hour live-in options depending on your family's needs.",
        aMr: "होय, गरजेनुसार ४, ८, १२ तास किंवा २४ तासांचे पर्याय उपलब्ध आहेत.",
      },
    ],
    copyNeedsApproval: true,
  },
  {
    slug: "nursing-care",
    image: "/images/services/nursing-care.jpg",
    cardTag: "Clinical Nursing",
    cardTagMr: "क्लिनिकल नर्सिंग",
    title: "Nursing care",
    titleMr: "नर्सिंग सेवा (Nursing care)",
    shortDesc: "Hospital-grade home nursing for injections, IV drips, sterile wound dressings, vitals monitoring, and post-surgery recovery.",
    shortDescMr: "इंजेक्शन, सलाईन, जखमेचे ड्रेसिंग, व्हायटल्स तपासणी आणि शस्त्रक्रियेनंतरची तज्ज्ञ शुश्रूषा.",
    hasSubOption: true,
    subOptions: ["Nursing", "Non-nursing"],
    heroEyebrow: "CARE AT HOME · CLINICAL NURSING",
    heroEyebrowMr: "घरीच सेवा · क्लिनिकल नर्सिंग",
    heroHeadline: "Qualified Home Nursing & Recovery Care",
    heroHeadlineMr: "घरीच तज्ज्ञ नर्सिंग आणि रिकव्हरी सेवा",
    heroSummary:
      "Hospital-grade clinical nursing in the comfort of home. From post-surgical wound dressings and IV infusions to vitals monitoring and catheter care, our registered nurses keep recovery safe and stress-free.",
    heroSummaryMr:
      "हॉस्पिटलसारखी सुरक्षित नर्सिंग सेवा आता घरबसल्या. शस्त्रक्रियेनंतरचे ड्रेसिंग, इंजेक्शन, सलाईन आणि व्हायटल्स तपासणीसाठी प्रशिक्षित नर्स तुमच्या घरी येतात.",
    whatItIs:
      "Home nursing care bridges the gap between hospital discharge and full recovery. You can choose qualified Nursing care (registered nurses for clinical procedures like IV lines, injections, Ryles tube, wound care) or Non-nursing support for gentler bedside assistance.",
    whatItIsMr:
      "हॉस्पिटलमधून घरी आल्यानंतर पूर्ण बरे होईपर्यंत नर्सिंग केअर अत्यंत महत्त्वाची असते. यामध्ये क्लिनिकल कामांसाठी 'Nursing' (इंजेक्शन, ड्रेसिंग, IV, कॅथेटर) किंवा साध्या मदतीसाठी 'Non-nursing' पर्याय निवडता येतो.",
    keyBenefits: [
      {
        title: "Hospital-Grade Clinical Protocols",
        titleMr: "रुग्णालयीन दर्जाची सुरक्षितता",
        desc: "Sterile wound dressings, IM/IV injections, and vitals tracking performed under strict clinical hygiene.",
        descMr: "पूर्ण स्वच्छतेसह निर्जंतुक ड्रेसिंग, इंजेक्शन्स आणि अचूक व्हायटल्स तपासणी.",
      },
      {
        title: "Nursing & Non-Nursing Flexibility",
        titleMr: "गरजेनुसार योग्य पर्याय",
        desc: "Pick registered nurses for medical procedures or non-nursing care for recovery observation and comfort.",
        descMr: "वैद्यकीय कामांसाठी नर्सिंग किंवा सामान्य देखरेखीसाठी नॉन-नर्सिंग सेवा निवडा.",
      },
      {
        title: "Doctor-Ready Digital Visit Logs",
        titleMr: "डॉक्टरांसाठी डिजिटल नोंदी",
        desc: "Every BP, SpO2, temperature, and medication entry is logged so your treating doctor stays in the loop.",
        descMr: "बीपी, ऑक्सिजन, ताप आणि औषधांच्या सर्व नोंदी डॉक्टरांसाठी उपलब्ध राहतात.",
      },
    ],
    scenarios: [
      {
        tag: "Post-Surgery",
        tagMr: "शस्त्रक्रियेनंतर",
        title: "Surgical wound dressing and stitch care at home",
        titleMr: "घरीच जखमेचे ड्रेसिंग आणि टाक्यांची काळजी",
        desc: "Avoid painful hospital commutes after knee, cardiac, or abdominal surgery. A nurse visits at home for sterile dressing changes.",
        descMr: "शस्त्रक्रियेनंतर प्रवासाचा त्रास टाळून घरीच सुरक्षित आणि स्वच्छ ड्रेसिंग सेवा मिळवा.",
      },
      {
        tag: "Hospital Discharge",
        tagMr: "हॉस्पिटल डिस्चार्ज",
        title: "IV antibiotics, catheter, or Ryles tube management",
        titleMr: "सलाईन, कॅथेटर किंवा फीडिंग ट्यूब व्यवस्थापन",
        desc: "Short-visit or shift-based nurses manage scheduled IV doses, feeding tubes, and vitals safely at home.",
        descMr: "ठरलेल्या वेळेत इंजेक्शन, सलाईन आणि ट्यूब केअरची जबाबदारी प्रशिक्षित नर्स सांभाळतात.",
      },
      {
        tag: "Infection & Fever",
        tagMr: "ताप व संसर्ग",
        title: "Short-term injections and vitals monitoring",
        titleMr: "इंजेक्शन आणि नियमित व्हायटल्स तपासणी",
        desc: "Single or twice-daily nurse visits for prescribed injections, nebulization, and blood pressure/sugar tracking.",
        descMr: "डॉक्टरांनी सांगितलेली इंजेक्शन्स, नेब्युलायझेशन आणि बीपी/शुगर तपासणीसाठी घरगुती भेट.",
      },
    ],
    careFlow: [
      {
        step: "01",
        title: "Select Nursing or Non-nursing",
        titleMr: "नर्सिंग किंवा नॉन-नर्सिंग निवडा",
        desc: "Tell us the prescribed procedure or recovery need and share your doctor's prescription if available.",
        descMr: "कोणत्या वैद्यकीय सेवेची गरज आहे ते सांगा आणि असल्यास प्रिस्क्रिप्शन शेअर करा.",
      },
      {
        step: "02",
        title: "Clinical coordinator review",
        titleMr: "तज्ज्ञ टीमकडून तपासणी",
        desc: "Our care team confirms visit duration (single visit vs. 12/24-hr shift) and assigns a certified nurse.",
        descMr: "आमची टीम एक वेळची भेट की शिफ्ट आवश्यक आहे ते ठरवून प्रमाणित नर्स नेमते.",
      },
      {
        step: "03",
        title: "Sterile care at your doorstep",
        titleMr: "घरी सुरक्षित शुश्रूषा",
        desc: "The nurse arrives with proper clinical gear, verifies vitals, and performs the care gently.",
        descMr: "नर्स आवश्यक वैद्यकीय साहित्यासह घरी येऊन तपासणी व उपचार पूर्ण करतात.",
      },
      {
        step: "04",
        title: "Digital report & follow-up",
        titleMr: "डिजिटल रिपोर्ट आणि फॉलो-अप",
        desc: "Vitals and visit notes are recorded digitally for your family and next doctor consultation.",
        descMr: "तपासणीची सर्व माहिती डिजिटल स्वरूपात जतन केली जाते.",
      },
    ],
    whoItIsFor:
      "Patients recovering after surgery, hospital discharge, or managing ongoing clinical care needs at home.",
    whoItIsForMr:
      "शस्त्रक्रियेनंतर किंवा हॉस्पिटलमधून घरी आल्यानंतर नियमित शुश्रूषेची गरज असलेल्या रुग्णांसाठी.",
    included: [
      "Choice of qualified Nursing or Non-nursing support",
      "Vitals monitoring (BP, Pulse, SpO2, Temp), injections, and IV management",
      "Sterile surgical wound dressings and suture care",
      "Catheter, Ryles tube, and tracheostomy care (Nursing tier)",
      "Clear digital visit updates shared with family and doctor",
    ],
    includedMr: [
      "नर्सिंग किंवा नॉन-नर्सिंग मदतीचा पर्याय",
      "व्हायटल्स तपासणी (BP, SpO2, ताप), इंजेक्शन आणि IV मदत",
      "स्वच्छ आणि निर्जंतुक जखमेचे ड्रेसिंग",
      "कॅथेटर आणि फीडिंग ट्यूब केअर (नर्सिंग श्रेणी)",
      "प्रत्येक भेटीचे डिजिटल अपडेट कुटुंबासोबत शेअर",
    ],
    faqs: [
      {
        q: "What is the difference between Nursing and Non-nursing?",
        qMr: "Nursing आणि Non-nursing मध्ये काय फरक आहे?",
        a: "Nursing care is provided by qualified nurses for clinical tasks (injections, IV, wound dressings, tubes). Non-nursing care is for recovery observation, hygiene, and daily comfort.",
        aMr: "Nursing मध्ये पात्र नर्स इंजेक्शन, IV, ड्रेसिंग यांसारखी कामे करतात. Non-nursing मध्ये दैनंदिन देखरेख व मदतीचा समावेश असतो.",
      },
      {
        q: "Can I book just a single visit for an injection or dressing?",
        qMr: "फक्त एका इंजेक्शन किंवा ड्रेसिंगसाठी सेवा मिळेल का?",
        a: "Yes, you can book single-visit nurse calls as well as 12-hour or 24-hour continuous shifts.",
        aMr: "होय, एक वेळच्या भेटीपासून ते १२ किंवा २४ तासांच्या शिफ्टपर्यंत सेवा उपलब्ध आहे.",
      },
      {
        q: "Do I need a doctor's prescription for injections or IVs?",
        qMr: "इंजेक्शन किंवा सलाईनसाठी डॉक्टरांचे प्रिस्क्रिप्शन आवश्यक आहे का?",
        a: "Yes, for safety and clinical compliance, a valid doctor's prescription is required for all injections and IV procedures.",
        aMr: "होय, रुग्णाच्या सुरक्षिततेसाठी सर्व इंजेक्शन व IV उपचारांसाठी डॉक्टरांचे प्रिस्क्रिप्शन आवश्यक असते.",
      },
    ],
    copyNeedsApproval: true,
  },
  {
    slug: "physiotherapy",
    image: "/images/services/physiotherapy.jpg",
    cardTag: "Home Rehab",
    cardTagMr: "फिजिओ पुनर्वसन",
    title: "Physiotherapy",
    titleMr: "फिजिओथेरपी (Physiotherapy)",
    shortDesc: "One-on-one home rehabilitation for joint pain, stroke, fractures, and post-op mobility—without tiring clinic travel.",
    shortDescMr: "सांधेदुखी, फ्रॅक्चर, पक्षाघात किंवा शस्त्रक्रियेनंतर घरीच वैयक्तिक व्यायाम आणि पुनर्वसन.",
    heroEyebrow: "CARE AT HOME · REHABILITATION",
    heroEyebrowMr: "घरीच सेवा · फिजिओथेरपी पुनर्वसन",
    heroHeadline: "Expert Physiotherapy Sessions at Home",
    heroHeadlineMr: "घरीच तज्ज्ञ फिजिओथेरपी आणि पुनर्वसन",
    heroSummary:
      "Restore strength, relieve pain, and regain mobility without tiring clinic commutes. Our licensed physiotherapists design personalized one-on-one recovery programs right in your living room.",
    heroSummaryMr:
      "क्लिनिकमध्ये जाण्याचा त्रास टाळून घरीच सांधेदुखीवर आराम, ताकद आणि हालचाल परत मिळवा. आमचे अनुभवी फिजिओथेरपिस्ट तुमच्या गरजेनुसार वैयक्तिक उपचार देतात.",
    whatItIs:
      "Home physiotherapy is specialized physical rehabilitation delivered one-on-one at your home. It combines manual therapy, guided therapeutic exercises, joint mobilization, and pain-relief techniques tailored to your exact condition—whether post-surgery, stroke recovery, or chronic back and knee pain.",
    whatItIsMr:
      "होम फिजिओथेरपी म्हणजे तुमच्या घरी वैयक्तिकरीत्या दिलेले शारीरिक पुनर्वसन. यामध्ये मॅन्युअल थेरपी, मार्गदर्शित व्यायाम, सांध्यांची हालचाल सुधारणे आणि वेदना कमी करण्याच्या पद्धतींचा समावेश असतो—ज्या शस्त्रक्रियेनंतर, पक्षाघातानंतर किंवा कंबर व गुडघेदुखीवर अत्यंत प्रभावी ठरतात.",
    keyBenefits: [
      {
        title: "Personalized 1-on-1 Rehab Plan",
        titleMr: "वैयक्तिक उपचार आराखडा",
        desc: "Every session starts with pain and range-of-motion assessment tailored to your pace and comfort.",
        descMr: "तुमच्या वेदना आणि क्षमतेनुसार प्रत्येक सेशनमध्ये वैयक्तिक व्यायाम ठरवले जातात.",
      },
      {
        title: "Zero Travel Stress or Waiting",
        titleMr: "प्रवासाचा त्रास शून्य",
        desc: "Recover safely at home without climbing stairs or commuting in traffic after surgery or injury.",
        descMr: "शस्त्रक्रियेनंतर किंवा दुखापतीनंतर प्रवास व प्रतीक्षा न करता घरीच आरामदायी उपचार.",
      },
      {
        title: "Measurable Session Progress",
        titleMr: "प्रगतीचा स्पष्ट मागोवा",
        desc: "Track joint flexibility, balance, and strength milestones week by week with clear home-exercise guidance.",
        descMr: "आठवड्यागणिक हालचाल, संतुलन आणि ताकदीतील सुधारणा नोंदवली जाते.",
      },
    ],
    scenarios: [
      {
        tag: "Orthopedic Rehab",
        tagMr: "हाडे व सांधे",
        title: "Knee replacement, hip surgery, or fracture recovery",
        titleMr: "गुडघा बदलणे, खुबा शस्त्रक्रिया किंवा फ्रॅक्चरनंतर",
        desc: "Gradual bending, weight-bearing, and gait training to help you walk confidently again.",
        descMr: "पाय वाकवणे, वजन पेलणे आणि पुन्हा आत्मविश्वासाने चालण्यासाठी टप्प्याटप्प्याने प्रशिक्षण.",
      },
      {
        tag: "Neuro Rehab",
        tagMr: "न्यूरो पुनर्वसन",
        title: "Stroke, paralysis, or balance recovery",
        titleMr: "पक्षाघात (Stroke) किंवा संतुलन सुधारणा",
        desc: "Focused neuro-muscular exercises to rebuild coordination, posture, and independence in daily movement.",
        descMr: "स्नायूंचे नियंत्रण, तोल सांभाळणे आणि दैनंदिन हालचाली परत मिळवण्यासाठी विशेष व्यायाम.",
      },
      {
        tag: "Pain Relief",
        tagMr: "वेदना निवारण",
        title: "Chronic back, neck, frozen shoulder, or arthritis pain",
        titleMr: "पाठदुखी, मानदुखी, फ्रोझन शोल्डर किंवा संधिवात",
        desc: "Targeted stretching, strengthening, and posture correction for lasting relief from stiffness.",
        descMr: "ताठरपणा आणि वेदना कमी करण्यासाठी अचूक स्ट्रेचिंग व स्नायू बळकटीकरण.",
      },
    ],
    careFlow: [
      {
        step: "01",
        title: "Book an assessment",
        titleMr: "प्राथमिक तपासणी बुक करा",
        desc: "Share your condition (e.g., knee pain, post-op, stroke) and preferred visit slot.",
        descMr: "तुमची समस्या (गुडघेदुखी, शस्त्रक्रियेनंतर इ.) आणि सोयीची वेळ सांगा.",
      },
      {
        step: "02",
        title: "First home evaluation",
        titleMr: "घरी येऊन सविस्तर तपासणी",
        desc: "A certified physiotherapist evaluates pain, joint mobility, and sets realistic weekly recovery goals.",
        descMr: "तज्ज्ञ फिजिओथेरपिस्ट घरी येऊन हालचाल व वेदना तपासतात आणि उपचाराचे उद्दिष्ट ठरवतात.",
      },
      {
        step: "03",
        title: "Guided therapy sessions",
        titleMr: "नियमित थेरपी सेशन्स",
        desc: "Hands-on mobilization and supervised exercises at home—plus simple routines to practice between visits.",
        descMr: "घरी हाताने दिलेली थेरपी व व्यायाम, तसेच मधल्या काळात करण्याचे सोपे व्यायाम.",
      },
      {
        step: "04",
        title: "Progress review & tapering",
        titleMr: "प्रगती तपासणी",
        desc: "As strength returns, sessions adjust smoothly toward independent daily maintenance.",
        descMr: "ताकद परत आल्यानंतर पुढील टप्प्यातील स्वतंत्र व्यायामाचे मार्गदर्शन दिले जाते.",
      },
    ],
    whoItIsFor:
      "Patients recovering from joint pain, fractures, stroke, or surgery who need guided movement at home.",
    whoItIsForMr:
      "सांधेदुखी, फ्रॅक्चर किंवा शस्त्रक्रियेनंतर घरीच व्यायामाची गरज असलेल्या रुग्णांसाठी.",
    included: [
      "One-on-one 45–60 minute home physiotherapy sessions at your preferred time",
      "Initial mobility, strength, and pain assessment",
      "Guided orthopedic, neuro, or geriatric rehabilitation exercises",
      "Home-safe exercise plan for days between visits",
      "Progress tracked across sessions without clinic travel",
    ],
    includedMr: [
      "तुमच्या सोयीच्या वेळी घरी ४५-६० मिनिटांचे वैयक्तिक फिजिओथेरपी सेशन",
      "सुरुवातीला हालचाल, ताकद आणि वेदनांची तपासणी",
      "हाडे, न्यूरो किंवा वृद्धांसाठी विशेष पुनर्वसन व्यायाम",
      "दोन सेशनच्या मधल्या दिवसांसाठी सोपा व्यायाम आराखडा",
      "प्रवासाशिवाय घरीच प्रगतीचा मागोवा",
    ],
    faqs: [
      {
        q: "How many sessions will I need?",
        qMr: "एकूण किती सेशन्स लागतील?",
        a: "After the first evaluation, your physiotherapist recommends a plan (often 5, 10, or 15 sessions) based on your recovery speed.",
        aMr: "पहिल्या तपासणीनंतर तुमच्या प्रकृतीनुसार फिजिओथेरपिस्ट ५, १० किंवा १५ सेशन्सचा आराखडा सुचवतात.",
      },
      {
        q: "Do I need any special gym equipment at home?",
        qMr: "घरी व्यायामाची विशेष साधने असणे गरजेचे आहे का?",
        a: "No. Physiotherapists bring essential portable tools (bands, weights if needed) and use safe home furniture like chairs or beds.",
        aMr: "नाही. फिजिओथेरपिस्ट आवश्यक पोर्टेबल साधने स्वतः आणतात आणि घरातील खुर्ची/बेडचा सुरक्षित वापर करतात.",
      },
      {
        q: "Are female physiotherapists available for women patients?",
        qMr: "महिला रुग्णांसाठी महिला फिजिओथेरपिस्ट उपलब्ध आहेत का?",
        a: "Yes, you can request a female or male physiotherapist while booking.",
        aMr: "होय, बुकिंग करताना तुम्ही महिला किंवा पुरुष फिजिओथेरपिस्टची मागणी करू शकता.",
      },
    ],
    copyNeedsApproval: true,
  },
  {
    slug: "diabetes-care",
    image: "/images/services/diabetes-care.jpg",
    cardTag: "Sugar & Diet",
    cardTagMr: "शुगर व आहार",
    title: "Diabetes care",
    titleMr: "मधुमेह सेवा (Diabetes care)",
    shortDesc: "Scheduled home glucose checks, insulin timing support, foot care inspection, and practical daily meal guidance.",
    shortDescMr: "नियमित शुगर तपासणी, इन्सुलिन व औषधांच्या वेळा, पायांची काळजी आणि घरगुती आहार मार्गदर्शन.",
    heroEyebrow: "CARE AT HOME · DIABETES MANAGEMENT",
    heroEyebrowMr: "घरीच सेवा · मधुमेह नियंत्रण",
    heroHeadline: "Structured Diabetes Care & Monitoring at Home",
    heroHeadlineMr: "घरीच मधुमेहावर अचूक नियंत्रण आणि मार्गदर्शन",
    heroSummary:
      "Keep blood sugar steady without guesswork. Our care team supports regular home glucose checks, insulin/medicine timing, foot care checks, and practical everyday meal habits.",
    heroSummaryMr:
      "रक्तातील साखरेवर अचूक नियंत्रण ठेवा. नियमित शुगर तपासणी, इन्सुलिन व औषधांच्या वेळा, पायांची काळजी आणि दैनंदिन आहारासाठी घरगुती मदत.",
    whatItIs:
      "Diabetes care at home helps adults and seniors avoid sudden sugar spikes or dangerous drops (hypoglycemia). Instead of relying on scattered paper notes, our nurses and care coordinators track fasting/post-meal readings, reinforce doctor-prescribed diet & medication schedules, and flag trends early.",
    whatItIsMr:
      "घरगुती मधुमेह सेवेमुळे रक्तातील साखर अचानक वाढणे किंवा कमी होणे टाळता येते. आमची टीम जेवणापूर्वी व नंतरच्या शुगर नोंदी ठेवते, औषधे व इन्सुलिनच्या वेळा पाळण्यास मदत करते आणि डॉक्टरांच्या तपासणीसाठी स्पष्ट अहवाल तयार ठेवते.",
    keyBenefits: [
      {
        title: "Consistent Sugar & Vitals Tracking",
        titleMr: "नियमित शुगर आणि व्हायटल्स नोंदी",
        desc: "Scheduled fasting and post-meal glucose checks alongside blood pressure monitoring.",
        descMr: "उपाशीपोटी आणि जेवणानंतरची शुगर तपासणी तसेच बीपीची नियमित नोंद.",
      },
      {
        title: "Insulin & Medicine Discipline",
        titleMr: "इन्सुलिन आणि औषधांचे अचूक पालन",
        desc: "Safe guidance on insulin administration, dose timing, and avoiding missed or double doses.",
        descMr: "इन्सुलिन घेण्याची योग्य पद्धत, औषधांच्या वेळा आणि डोस चुकू नये म्हणून काळजी.",
      },
      {
        title: "Practical Indian Diet Support",
        titleMr: "घरगुती आहाराचे सोपे मार्गदर्शन",
        desc: "Realistic meal-timing and portion tips tailored to your family's regular home-cooked food.",
        descMr: "तुमच्या नेहमीच्या घरगुती जेवणानुसार वेळा आणि प्रमाणाचे व्यावहारिक मार्गदर्शन.",
      },
    ],
    scenarios: [
      {
        tag: "Senior Care",
        tagMr: "ज्येष्ठ नागरिक",
        title: "Seniors struggling with insulin shots or multiple tablets",
        titleMr: "इन्सुलिन किंवा अनेक गोळ्यांची वेळ सांभाळणे कठीण असल्यास",
        desc: "A visiting nurse assists with accurate insulin dosing and organizes daily pill schedules safely.",
        descMr: "नर्स घरी येऊन योग्य प्रमाणात इन्सुलिन देण्यास व औषधांचे वेळापत्रक लावण्यास मदत करतात.",
      },
      {
        tag: "Post-Hospital",
        tagMr: "रुग्णालयानंतर",
        title: "Stabilizing fluctuating sugar levels after illness or surgery",
        titleMr: "आजारपण किंवा शस्त्रक्रियेनंतर चढ-उतार होणारी शुगर स्थिर करणे",
        desc: "Frequent home checks and structured logs help your physician fine-tune doses quickly.",
        descMr: "वारंवार तपासणी आणि नोंदींमुळे डॉक्टरांना औषधांचा डोस अचूक ठरवणे सोपे होते.",
      },
      {
        tag: "Preventive Care",
        tagMr: "प्रतिबंधात्मक काळजी",
        title: "Foot care, wound checks, and HbA1c follow-up",
        titleMr: "पायांची तपासणी, जखमेची काळजी आणि HbA1c फॉलो-अप",
        desc: "Early inspection of minor foot cuts or numbness prevents serious diabetic complications.",
        descMr: "पायांना होणाऱ्या छोट्या जखमा किंवा बधिरपणाची लवकर तपासणी करून मोठे धोके टाळता येतात.",
      },
    ],
    careFlow: [
      {
        step: "01",
        title: "Share current reports & meds",
        titleMr: "सध्याचे रिपोर्ट्स आणि औषधे सांगा",
        desc: "Tell us your recent HbA1c/sugar range and current diabetes prescription.",
        descMr: "अलीकडील शुगर/HbA1c रिपोर्ट आणि सध्या सुरू असलेली औषधे शेअर करा.",
      },
      {
        step: "02",
        title: "Set a monitoring schedule",
        titleMr: "तपासणीचे वेळापत्रक ठरवा",
        desc: "Choose home nurse visits for insulin/sugar checks or guided remote + home check-ins.",
        descMr: "घरी नर्स भेटी किंवा नियमित तपासणीचे वेळापत्रक निवडा.",
      },
      {
        step: "03",
        title: "Daily checks & diet nudges",
        titleMr: "नियमित तपासणी व आहार मदत",
        desc: "Readings are logged cleanly with meal and medicine timing notes.",
        descMr: "जेवण आणि औषधांच्या वेळेसह प्रत्येक शुगर रीडिंगची नोंद ठेवली जाते.",
      },
      {
        step: "04",
        title: "Doctor-ready trend summary",
        titleMr: "डॉक्टरांसाठी अचूक सारांश",
        desc: "Walk into your next endocrinologist/physician visit with complete, organized sugar trends.",
        descMr: "पुढील डॉक्टर भेटीसाठी संपूर्ण शुगर ट्रेंड रिपोर्ट तयार मिळतो.",
      },
    ],
    whoItIsFor:
      "Adults and seniors managing blood sugar at home who benefit from regular checks, insulin support, and routine follow-up.",
    whoItIsForMr:
      "घरी रक्तातील साखरेचे नियमित नियंत्रण आणि मार्गदर्शनाची गरज असलेल्या रुग्णांसाठी.",
    included: [
      "Scheduled home blood sugar checks (fasting & PP) and vitals logging",
      "Safe insulin administration and medicine schedule support",
      "Diabetic foot inspection and minor wound care checks",
      "Practical meal-timing and hydration guidance",
      "Structured readings shared for timely doctor review",
    ],
    includedMr: [
      "नियमित घरगुती शुगर (उपाशीपोटी व जेवणानंतर) आणि व्हायटल्स तपासणी",
      "सुरक्षित इन्सुलिन देणे आणि औषधांच्या वेळेसाठी मदत",
      "पायांची तपासणी आणि लहान जखमांची काळजी",
      "आहाराच्या वेळा आणि पाण्याबाबत व्यावहारिक मार्गदर्शन",
      "डॉक्टरांच्या तपासणीसाठी नोंदी उपलब्ध",
    ],
    faqs: [
      {
        q: "Do you provide a glucometer or use the patient's own?",
        qMr: "तपासणीसाठी ग्लुकोमीटर तुम्ही आणता की आमचा वापरता?",
        a: "Our visiting nurse carries a calibrated glucometer with sterile single-use lancets, or can log readings on your home device.",
        aMr: "आमची नर्स स्वतःचे कॅलिब्रेटेड ग्लुकोमीटर आणि नवीन सुई आणते, किंवा तुमच्या मशीनवरही तपासणी करू शकते.",
      },
      {
        q: "Can a nurse visit twice a day just for insulin shots?",
        qMr: "फक्त इन्सुलिन देण्यासाठी दिवसातून दोनदा नर्स येऊ शकते का?",
        a: "Yes, short morning and evening visit plans are available for patients who need help with daily insulin injections.",
        aMr: "होय, सकाळी आणि संध्याकाळी इन्सुलिन देण्यासाठी स्वतंत्र शॉर्ट-व्हिजिट प्लॅन्स उपलब्ध आहेत.",
      },
      {
        q: "Does this replace my diabetes doctor?",
        qMr: "ही सेवा आमच्या मधुमेह डॉक्टरांचा पर्याय आहे का?",
        a: "No—we work alongside your treating doctor by ensuring their prescribed plan is followed accurately every day at home.",
        aMr: "नाही—ही सेवा तुमच्या डॉक्टरांच्या उपचारांना घरी अचूकपणे राबवण्यासाठी मदत करते.",
      },
    ],
    copyNeedsApproval: true,
  },
  {
    slug: "trained-attendants",
    image: "/images/services/trained-attendants.jpg",
    cardTag: "Bedside Care",
    cardTagMr: "बेडसाईड मदत",
    title: "Trained attendants",
    titleMr: "प्रशिक्षित अटेंडंट (Trained attendants)",
    shortDesc: "Verified male & female attendants for bathing, grooming, feeding, wheelchair transfers, and 12/24-hour bedside support.",
    shortDescMr: "आंघोळ, स्वच्छता, जेवण, व्हीलचेअर मदत आणि १२/२४ तास सेवेसाठी पडताळलेले अटेंडंट.",
    heroEyebrow: "CARE AT HOME · TRAINED ATTENDANTS",
    heroEyebrowMr: "घरीच सेवा · प्रशिक्षित अटेंडंट",
    heroHeadline: "Trusted Trained Attendants at Home",
    heroHeadlineMr: "घरीच विश्वासार्ह आणि प्रशिक्षित अटेंडंट सेवा",
    heroSummary:
      "Dependable bedside and daily-living assistance for patients who need help with bathing, dressing, feeding, toileting, and safe mobility—delivered with patience and respect.",
    heroSummaryMr:
      "आंघोळ, कपडे बदलणे, जेवण, स्वच्छता आणि सुरक्षित हालचालीसाठी मदत लागणाऱ्या रुग्णांसाठी संयमी, प्रशिक्षित आणि विश्वासार्ह अटेंडंट सेवा.",
    whatItIs:
      "Trained attendants (also known as bedside assistants or GDAs) are non-medical care professionals trained in safe patient handling, personal hygiene, bed-to-wheelchair transfers, and continuous observation. They bridge the exhausting physical load families face during recovery or chronic illness.",
    whatItIsMr:
      "प्रशिक्षित अटेंडंट (बेडसाईड असिस्टंट) हे रुग्णांची वैयक्तिक स्वच्छता, बेडवरून व्हीलचेअरवर नेणे, जेवण भरवणे आणि सतत देखरेख ठेवण्यासाठी प्रशिक्षित असतात. आजारपणात कुटुंबावर येणारा शारीरिक ताण ते हलका करतात.",
    keyBenefits: [
      {
        title: "Daily Assistance with Dignity",
        titleMr: "आदराने दैनंदिन मदत",
        desc: "Help with sponge baths, grooming, diaper/linen changes, and feeding with complete respect.",
        descMr: "स्पंज बाथ, कपडे, डायपर/चादरी बदलणे आणि जेवणासाठी पूर्ण आदराने मदत.",
      },
      {
        title: "Safe Mobility & Transfer Support",
        titleMr: "सुरक्षित हालचाल आणि आधार",
        desc: "Trained techniques for turning bedridden patients (preventing bedsores) and wheelchair transfers.",
        descMr: "बेडसोअर्स टाळण्यासाठी कूस बदलणे आणि व्हीलचेअरवर सुरक्षित बसवण्याचे प्रशिक्षण.",
      },
      {
        title: "Background-Verified & Shift-Ready",
        titleMr: "पडताळलेले व शिफ्टनुसार उपलब्ध",
        desc: "Male and female attendants available for 12-hour day/night shifts or 24-hour live-in care.",
        descMr: "दिवस, रात्र (१२ तास) किंवा २४ तास सेवेसाठी पुरुष व महिला अटेंडंट उपलब्ध.",
      },
    ],
    scenarios: [
      {
        tag: "Bedridden Care",
        tagMr: "बेडवर असलेल्या रुग्णांसाठी",
        title: "Positioning, sponge bath, and hygiene for bedridden loved ones",
        titleMr: "बेडवरील रुग्णांची स्वच्छता आणि कूस बदलणे",
        desc: "Regular 2-hour turning, skin care, and clean bedding reduce discomfort and pressure sores.",
        descMr: "दर २ तासांनी कूस बदलणे आणि स्वच्छता ठेवल्यामुळे जखमा व अस्वस्थता टळते.",
      },
      {
        tag: "Night Support",
        tagMr: "रात्रीची काळजी",
        title: "Overnight attendant so family caregivers can rest",
        titleMr: "कुटुंबाच्या विश्रांतीसाठी रात्रीची अटेंडंट सेवा",
        desc: "An alert night attendant helps with washroom trips, water, and restlessness through the night.",
        descMr: "रात्री वॉशरूमला नेणे, पाणी देणे आणि लक्ष ठेवण्यासाठी रात्रपाळी अटेंडंट.",
      },
      {
        tag: "Post-Discharge",
        tagMr: "डिस्चार्जनंतर",
        title: "Transition support right after returning from hospital",
        titleMr: "हॉस्पिटलमधून घरी आल्यावर सुरुवातीची मदत",
        desc: "Immediate hands-on support during the first critical weeks of weakness or limited mobility.",
        descMr: "अशक्तपणा किंवा हालचालींच्या मर्यादेत सुरुवातीच्या काही आठवड्यांत तत्काळ आधार.",
      },
    ],
    careFlow: [
      {
        step: "01",
        title: "Tell us patient mobility & shift",
        titleMr: "रुग्णाची स्थिती आणि शिफ्ट सांगा",
        desc: "Share whether the patient is mobile, needs wheelchair help, or is bedridden, plus day/night/24-hr preference.",
        descMr: "रुग्ण चालू शकतो का, व्हीलचेअरवर आहे की बेडवर, आणि कोणती शिफ्ट हवी आहे ते सांगा.",
      },
      {
        step: "02",
        title: "Verified attendant assignment",
        titleMr: "प्रशिक्षित अटेंडंटची नेमणूक",
        desc: "We assign a background-checked male or female attendant experienced in similar care.",
        descMr: "अनुभव व गरजेनुसार पडताळलेला पुरुष किंवा महिला अटेंडंट नेमला जातो.",
      },
      {
        step: "03",
        title: "Smooth home handover",
        titleMr: "घरी कामाची सुरुवात",
        desc: "Your care coordinator aligns daily hygiene, feeding, and medicine-reminder routines on Day 1.",
        descMr: "पहिल्याच दिवशी स्वच्छता, जेवण आणि औषधांच्या वेळांचे वेळापत्रक समजावून दिले जाते.",
      },
      {
        step: "04",
        title: "Ongoing supervision & backup",
        titleMr: "सतत देखरेख आणि बॅकअप",
        desc: "Regular check-ins from VivoQuest ensure consistent quality and quick replacement if ever needed.",
        descMr: "सेवेचा दर्जा टिकवण्यासाठी आमची टीम नियमित संपर्कात राहते.",
      },
    ],
    whoItIsFor:
      "Patients or seniors who need reliable assistance with bathing, dressing, feeding, and safe movement.",
    whoItIsForMr:
      "आंघोळ, कपडे, जेवण आणि सुरक्षित हालचालीसाठी मदतीची गरज असलेल्या रुग्णांसाठी.",
    included: [
      "Background-verified male and female trained attendants",
      "Personal hygiene: sponge bath, oral care, grooming, and diaper changes",
      "Feeding support and timely oral medication reminders",
      "Safe bed-to-wheelchair transfers, walking support, and turning",
      "Flexible 12-hour day, 12-hour night, or 24-hour live-in home support",
    ],
    includedMr: [
      "पडताळलेले पुरुष व महिला प्रशिक्षित अटेंडंट",
      "स्वच्छता: स्पंज बाथ, तोंडाची स्वच्छता, डायपर बदलणे",
      "जेवण भरवणे आणि वेळेवर औषधांची आठवण",
      "बेडवरून व्हीलचेअरवर नेणे, चालण्यात मदत आणि कूस बदलणे",
      "दिवस, रात्र किंवा २४ तास शिफ्टनुसार लवचिक सेवा",
    ],
    faqs: [
      {
        q: "Do trained attendants give injections or IV drips?",
        qMr: "प्रशिक्षित अटेंडंट इंजेक्शन किंवा सलाईन लावतात का?",
        a: "No. Attendants handle personal care, mobility, and feeding. For injections, IVs, or wound dressings, please book Nursing care.",
        aMr: "नाही. अटेंडंट दैनंदिन व वैयक्तिक मदत करतात. इंजेक्शन किंवा ड्रेसिंगसाठी 'Nursing care' निवडा.",
      },
      {
        q: "What are the shift timings?",
        qMr: "शिफ्टच्या वेळा काय असतात?",
        a: "Standard shifts are 12 hours (typically 8 AM–8 PM or 8 PM–8 AM) or 24-hour live-in care.",
        aMr: "सामान्यतः १२ तासांची दिवस/रात्र शिफ्ट (सकाळी ८ ते रात्री ८) किंवा २४ तासांची सेवा असते.",
      },
      {
        q: "What if we need a replacement attendant?",
        qMr: "जर अटेंडंट बदलायचा असेल तर काय?",
        a: "Just message or call our care team—we arrange a smooth replacement without disrupting your loved one's care.",
        aMr: "आमच्या केअर टीमला कळवल्यास सेवा खंडित न होता त्वरित दुसरा अटेंडंट दिला जातो.",
      },
    ],
    copyNeedsApproval: true,
  },
  {
    slug: "medical-equipment",
    image: "/images/services/medical-equipment.jpg",
    cardTag: "Rent or Buy",
    cardTagMr: "भाडे व खरेदी",
    title: "Medical equipment",
    titleMr: "वैद्यकीय उपकरणे (Medical equipment)",
    shortDesc: "Sanitized hospital beds, wheelchairs, oxygen concentrators, and vital monitors delivered and installed at home.",
    shortDescMr: "सॅनिटाइज्ड हॉस्पिटल बेड, व्हीलचेअर, ऑक्सिजन कॉन्सन्ट्रेटर आणि मॉनिटर्स घरपोच सेटअपसह.",
    heroEyebrow: "CARE AT HOME · EQUIPMENT & SETUP",
    heroEyebrowMr: "घरीच सेवा · वैद्यकीय उपकरणे",
    heroHeadline: "Hospital-Grade Medical Equipment Delivered Home",
    heroHeadlineMr: "घरीच हॉस्पिटल दर्जाची वैद्यकीय उपकरणे आणि सेटअप",
    heroSummary:
      "Turn any bedroom into a safe, comfortable recovery space. Rent or buy sanitized hospital beds, wheelchairs, oxygen concentrators, and patient monitors with doorstep delivery and setup.",
    heroSummaryMr:
      "घरातील खोलीला सुरक्षित रिकव्हरी रूम बनवा. सॅनिटाइज्ड हॉस्पिटल बेड, व्हीलचेअर, ऑक्सिजन कॉन्सन्ट्रेटर आणि मॉनिटर्स घरपोच डिलिव्हरी व सेटअपसह मिळवा.",
    whatItIs:
      "Setting up home care often requires specialized equipment—and buying everything new for a few weeks of recovery can be expensive and confusing. VivoQuest helps you choose the right clinically sanitized equipment on flexible rental or purchase plans, delivered and demonstrated at home.",
    whatItIsMr:
      "घरी रुग्णाची काळजी घेण्यासाठी अनेकदा खास उपकरणांची गरज असते. काही आठवड्यांच्या रिकव्हरीसाठी नवीन उपकरणे विकत घेणे खर्चिक ठरू शकते. म्हणूनच VivoQuest भाड्याने किंवा खरेदीसाठी स्वच्छ व सुरक्षित उपकरणे घरपोच सेटअपसह उपलब्ध करून देते.",
    keyBenefits: [
      {
        title: "Sanitized & Safety-Tested Gear",
        titleMr: "स्वच्छ आणि सुरक्षित तपासलेली उपकरणे",
        desc: "Every bed, mattress, and respiratory device is thoroughly disinfected and function-checked before dispatch.",
        descMr: "प्रत्येक बेड, गादी आणि मशीन पाठवण्यापूर्वी पूर्णपणे सॅनिटाइज व तपासले जाते.",
      },
      {
        title: "Expert Guidance on What Fits",
        titleMr: "योग्य उपकरणाचे अचूक मार्गदर्शन",
        desc: "Not sure between a manual or motorized bed, or 5L vs 10L oxygen? Our team helps you pick right.",
        descMr: "मॅन्युअल की मोटोराइज्ड बेड, किंवा कोणता ऑक्सिजन कॉन्सन्ट्रेटर योग्य—यासाठी तज्ज्ञ मदत.",
      },
      {
        title: "Doorstep Delivery & Demo",
        titleMr: "घरपोच डिलिव्हरी आणि प्रात्यक्षिक",
        desc: "Quick delivery, room installation, and hands-on usage demo for your family across Mumbai, Thane & Navi Mumbai.",
        descMr: "मुंबई, ठाणे व नवी मुंबईत घरपोच आणून बसवून देणे आणि वापरण्याचे प्रात्यक्षिक.",
      },
    ],
    scenarios: [
      {
        tag: "Home Recovery",
        tagMr: "घरगुती रिकव्हरी",
        title: "Hospital bed & air mattress for post-surgery or bedridden care",
        titleMr: "शस्त्रक्रियेनंतर किंवा बेडवरील रुग्णासाठी हॉस्पिटल बेड व एअर मॅट्रेस",
        desc: "Adjustable backrest and height make feeding, sitting up, and caregiving much easier on everyone.",
        descMr: "बेडची उंची आणि पाठ वर-खाली करता येत असल्याने रुग्णाला व काळजीवाहकाला सोपे जाते.",
      },
      {
        tag: "Respiratory Care",
        tagMr: "श्वसन सहाय्य",
        title: "Oxygen concentrator, BiPAP/CPAP, or suction machine at home",
        titleMr: "घरीच ऑक्सिजन कॉन्सन्ट्रेटर, BiPAP किंवा सक्शन मशीन",
        desc: "Reliable respiratory support delivered urgently with backup guidance and filter checks.",
        descMr: "तातडीच्या गरजेसाठी विश्वसनीय ऑक्सिजन व श्वसन उपकरणे त्वरित उपलब्ध.",
      },
      {
        tag: "Mobility Aids",
        tagMr: "हालचालीची साधने",
        title: "Wheelchairs, commode chairs, walkers, and patient monitors",
        titleMr: "व्हीलचेअर, कमोड चेअर, वॉकर आणि पेशंट मॉनिटर्स",
        desc: "Lightweight folding wheelchairs and bedside commodes that fit comfortably in Indian apartments.",
        descMr: "घरात सहज वापरता येतील अशा हलक्या व्हीलचेअर, वॉकर आणि मॉनिटर्स.",
      },
    ],
    careFlow: [
      {
        step: "01",
        title: "Tell us what you need",
        titleMr: "कोणते उपकरण हवे ते सांगा",
        desc: "Request a specific item or describe the patient's condition so we recommend the right setup.",
        descMr: "हवे असलेले उपकरण सांगा किंवा रुग्णाची स्थिती सांगा, आम्ही योग्य पर्याय सुचवतो.",
      },
      {
        step: "02",
        title: "Rent or buy quote",
        titleMr: "भाडे किंवा खरेदी पर्याय",
        desc: "Get transparent weekly/monthly rental or purchase pricing with zero hidden fees.",
        descMr: "साप्ताहिक/मासिक भाडे किंवा खरेदीचे पारदर्शक दर तपासा.",
      },
      {
        step: "03",
        title: "Delivery & home installation",
        titleMr: "डिलिव्हरी आणि घरी सेटअप",
        desc: "Our technician delivers, assembles the equipment in your room, and tests every control.",
        descMr: "आमचा टेक्निशियन घरी येऊन उपकरण बसवतो आणि सर्व बटणे तपासून दाखवतो.",
      },
      {
        step: "04",
        title: "Demo & easy pickup",
        titleMr: "वापरण्याचे प्रशिक्षण व परत नेणे",
        desc: "Family members get a clear demo; when recovery is complete, we pick up rentals hassle-free.",
        descMr: "कुटुंबाला वापराची माहिती दिली जाते आणि काम झाल्यावर भाड्याचे उपकरण परत नेले जाते.",
      },
    ],
    whoItIsFor:
      "Families setting up safe home recovery who need hospital beds, wheelchairs, respiratory gear, or monitoring devices.",
    whoItIsForMr:
      "घरी सुरक्षित रिकव्हरीसाठी हॉस्पिटल बेड, व्हीलचेअर किंवा मॉनिटर्सची गरज असलेल्या कुटुंबांसाठी.",
    included: [
      "Hospital beds (manual & motorized), anti-bedsore air mattresses",
      "Wheelchairs, walkers, commode chairs, and IV stands",
      "Oxygen concentrators, BiPAP/CPAP, nebulizers, and vital monitors",
      "Guidance on choosing the right setup for your room size",
      "Delivery, setup, and pickup across Mumbai, Thane, and Navi Mumbai",
    ],
    includedMr: [
      "हॉस्पिटल बेड (मॅन्युअल व मोटोराइज्ड), एअर मॅट्रेस",
      "व्हीलचेअर, वॉकर, कमोड चेअर आणि सलाईन स्टँड",
      "ऑक्सिजन कॉन्सन्ट्रेटर, BiPAP, नेब्युलायझर आणि व्हायटल मॉनिटर्स",
      "खोलीच्या आकारानुसार योग्य उपकरण निवडण्यास मार्गदर्शन",
      "मुंबई, ठाणे आणि नवी मुंबईत डिलिव्हरी, सेटअप आणि पिकअप",
    ],
    faqs: [
      {
        q: "Can I rent equipment for just 2 weeks or 1 month?",
        qMr: "फक्त २ आठवडे किंवा १ महिन्यासाठी उपकरण भाड्याने मिळेल का?",
        a: "Yes, we offer flexible short-term and monthly rental plans so you only pay for the duration you need.",
        aMr: "होय, गरजेनुसार अल्पकालीन आणि मासिक भाड्याचे लवचिक पर्याय उपलब्ध आहेत.",
      },
      {
        q: "How quickly can equipment be delivered?",
        qMr: "उपकरण किती वेळात घरी पोहोचते?",
        a: "Most standard equipment (beds, wheelchairs, oxygen concentrators) is delivered same-day or within 24 hours across Mumbai, Thane, and Navi Mumbai.",
        aMr: "मुंबई, ठाणे व नवी मुंबईत बहुतेक उपकरणे त्याच दिवशी किंवा २४ तासांत पोहोचवली जातात.",
      },
      {
        q: "What if a rented machine stops working?",
        qMr: "भाड्याने घेतलेले मशीन बंद पडल्यास काय?",
        a: "Our support team provides quick troubleshooting or a priority replacement unit at no extra charge.",
        aMr: "आमची टीम त्वरित तांत्रिक मदत किंवा बदली मशीन उपलब्ध करून देते.",
      },
    ],
    copyNeedsApproval: true,
  },
  {
    slug: "counselling",
    image: "/images/services/counselling.jpg",
    cardTag: "Mental Wellness",
    cardTagMr: "मानसिक आधार",
    title: "Counselling",
    titleMr: "समुपदेशन (Counselling)",
    shortDesc: "Private, empathetic conversations with trained counsellors for patients and family caregivers navigating recovery stress.",
    shortDescMr: "आजारपण व दीर्घकालीन सेवेचा ताण हलका करण्यासाठी रुग्ण आणि कुटुंबासाठी गोपनीय समुपदेशन.",
    heroEyebrow: "CARE AT HOME · EMOTIONAL WELLBEING",
    heroEyebrowMr: "घरीच सेवा · मानसिक आधार",
    heroHeadline: "Compassionate Counselling for Patients & Families",
    heroHeadlineMr: "रुग्ण आणि कुटुंबासाठी संवेदनशील मानसिक आधार",
    heroSummary:
      "Healing isn't only physical. Speak privately with trained healthcare counsellors who help patients and family caregivers navigate recovery anxiety, chronic illness stress, and caregiver burnout.",
    heroSummaryMr:
      "बरे होणे म्हणजे फक्त शारीरिक उपचार नव्हेत. आजारपणाची भीती, दीर्घकालीन ताण आणि कुटुंबातील काळजीवाहकांचा थकवा कमी करण्यासाठी प्रशिक्षित समुपदेशकांशी गोपनीय संवाद साधा.",
    whatItIs:
      "Medical counselling provides a safe, judgment-free space for both patients and their families. Facing a new diagnosis, prolonged bed rest, or caring for an aging parent can feel overwhelming. Our counsellors offer practical coping tools, emotional clarity, and calm guidance via phone, video, or home sessions.",
    whatItIsMr:
      "वैद्यकीय समुपदेशन रुग्ण आणि त्यांच्या कुटुंबाला सुरक्षित आणि मोकळेपणाने बोलण्याची संधी देते. गंभीर आजाराचे निदान, दीर्घकाळ विश्रांती किंवा वृद्ध आई-वडिलांची सेवा करताना येणारा मानसिक ताण हाताळण्यासाठी आमचे समुपदेशक फोन, व्हिडिओ किंवा घरी येऊन मदत करतात.",
    keyBenefits: [
      {
        title: "Safe, Confidential Conversations",
        titleMr: "सुरक्षित आणि गोपनीय संवाद",
        desc: "Private one-on-one sessions where patients or family members can share fears openly without judgment.",
        descMr: "रुग्ण आणि कुटुंबातील सदस्यांसाठी कोणतीही भीती न बाळगता बोलण्याची गोपनीय जागा.",
      },
      {
        title: "Support for Family Caregivers",
        titleMr: "काळजीवाहक कुटुंबासाठी आधार",
        desc: "Practical strategies to manage caregiver guilt, exhaustion, and balancing work with family care.",
        descMr: "सेवा करताना येणारा थकवा, ताण आणि काम व घराचा समतोल साधण्यासाठी व्यावहारिक मदत.",
      },
      {
        title: "Flexible Phone, Video, or Home Format",
        titleMr: "फोन, व्हिडिओ किंवा घरगुती पर्याय",
        desc: "Connect in the format most comfortable for you—from a quiet phone call to a family video session.",
        descMr: "तुमच्या सोयीनुसार फोन कॉल, व्हिडिओ कॉल किंवा घरगुती भेटीद्वारे सल्लामसलत.",
      },
    ],
    scenarios: [
      {
        tag: "Patient Recovery",
        tagMr: "रुग्णाची मानसिकता",
        title: "Anxiety or low mood after surgery, stroke, or new diagnosis",
        titleMr: "शस्त्रक्रिया किंवा मोठ्या आजारानंतर येणारी निराशा व भीती",
        desc: "Helps patients accept recovery timelines, stay motivated for physiotherapy, and sleep better.",
        descMr: "बरे होण्याच्या प्रक्रियेचा स्वीकार करून फिजिओथेरपी व उपचारांसाठी सकारात्मकता टिकवून ठेवण्यास मदत.",
      },
      {
        tag: "Caregiver Burnout",
        tagMr: "काळजीवाहकाचा ताण",
        title: "Emotional fatigue from caring for a chronically ill parent",
        titleMr: "दीर्घकाळ सेवा करणाऱ्या कुटुंबीयांसाठी मानसिक दिलासा",
        desc: "Gives spouses and adult children tools to set healthy boundaries and share care responsibilities.",
        descMr: "जबाबदाऱ्या वाटून घेणे आणि स्वतःच्या मानसिक आरोग्याची काळजी घेण्यासाठी मार्गदर्शन.",
      },
      {
        tag: "Family Alignment",
        tagMr: "कौटुंबिक संवाद",
        title: "Helping families make calm care decisions together",
        titleMr: "कुटुंबाने मिळून योग्य निर्णय घेण्यासाठी मदत",
        desc: "Facilitated family conversations when siblings or relatives need clarity on long-term care plans.",
        descMr: "दीर्घकालीन सेवेचे नियोजन करताना कुटुंबात एकमत आणि शांतता राहण्यासाठी मदत.",
      },
    ],
    careFlow: [
      {
        step: "01",
        title: "Request a private callback",
        titleMr: "गोपनीय कॉलची विनंती करा",
        desc: "Book a slot for yourself, a parent, or your family and choose phone, WhatsApp, or video.",
        descMr: "स्वतःसाठी किंवा कुटुंबासाठी फोन, WhatsApp किंवा व्हिडिओ कॉलचा पर्याय निवडा.",
      },
      {
        step: "02",
        title: "Counsellor matching",
        titleMr: "योग्य समुपदेशकाची निवड",
        desc: "We pair you with an empathetic counsellor fluent in your preferred language (English, Marathi, Hindi).",
        descMr: "तुमच्या पसंतीच्या भाषेत (मराठी, हिंदी, इंग्रजी) बोलणाऱ्या समुपदेशकाची नेमणूक होते.",
      },
      {
        step: "03",
        title: "Guided listening & coping plan",
        titleMr: "संवाद आणि मानसिक आधार",
        desc: "Talk through immediate worries and receive simple, actionable emotional coping steps.",
        descMr: "मनातील चिंता मोकळेपणाने मांडा आणि तणाव कमी करण्याचे सोपे उपाय जाणून घ्या.",
      },
      {
        step: "04",
        title: "Optional follow-up sessions",
        titleMr: "आवश्यकतेनुसार पुढील सेशन्स",
        desc: "Continue with weekly or bi-weekly check-ins as your family's care journey progresses.",
        descMr: "गरजेनुसार साप्ताहिक किंवा पाक्षिक फॉलो-अप सेशन्स घेता येतात.",
      },
    ],
    whoItIsFor:
      "Patients and family caregivers navigating recovery stress, long-term care decisions, or emotional fatigue.",
    whoItIsForMr:
      "दीर्घकालीन आजार किंवा रिकव्हरीच्या काळात मानसिक आधाराची गरज असलेले रुग्ण आणि कुटुंबीय.",
    included: [
      "Private, supportive 45-minute conversations with trained counsellors",
      "Practical coping support for both patients and family caregivers",
      "Guidance on managing post-diagnosis fear, sleep stress, and fatigue",
      "Choice of Phone, WhatsApp, or Video callback scheduling",
      "Available in English, Marathi, and Hindi",
    ],
    includedMr: [
      "प्रशिक्षित समुपदेशकांसोबत ४५ मिनिटांचा गोपनीय आणि आश्वासक संवाद",
      "रुग्ण आणि कुटुंबातील काळजीवाहकांसाठी मानसिक आधार",
      "आजाराची भीती, झोपेचा ताण आणि थकवा कमी करण्यासाठी मदत",
      "फोन, WhatsApp किंवा व्हिडिओ कॉलद्वारे सोयीची वेळ",
      "मराठी, हिंदी आणि इंग्रजी भाषेत उपलब्ध",
    ],
    faqs: [
      {
        q: "Is everything discussed kept strictly confidential?",
        qMr: "समुपदेशनातील सर्व माहिती गोपनीय ठेवली जाते का?",
        a: "Yes. All counselling conversations are strictly private and never shared outside your consented session.",
        aMr: "होय. समुपदेशनातील सर्व संवाद पूर्णपणे गोपनीय ठेवले जातात.",
      },
      {
        q: "Can family caregivers book a session for themselves?",
        qMr: "रुग्णाची काळजी घेणारे कुटुंबीय स्वतःसाठी सेशन बुक करू शकतात का?",
        a: "Absolutely. Caregiver burnout is very common, and many families book sessions specifically to support the primary caregiver.",
        aMr: "नक्कीच. रुग्णाची सेवा करताना येणारा मानसिक थकवा कमी करण्यासाठी कुटुंबीय स्वतःसाठी सेशन घेऊ शकतात.",
      },
      {
        q: "Can we speak in Marathi or Hindi?",
        qMr: "आम्ही मराठी किंवा हिंदीमध्ये बोलू शकतो का?",
        a: "Yes, we have counsellors comfortable in Marathi, Hindi, and English.",
        aMr: "होय, मराठी, हिंदी आणि इंग्रजी भाषेत समुपदेशक उपलब्ध आहेत.",
      },
    ],
    copyNeedsApproval: true,
  },
];

/** Kept disabled for now so they are easy to re-enable later. */
export const DISABLED_HOMECARE_SERVICES = [
  { slug: "critical-care", title: "Critical care" },
  { slug: "doctor-consultation", title: "Doctor consultation" },
  { slug: "mother-and-baby-care", title: "Mother and baby care" },
  { slug: "vaccination", title: "Vaccination" },
] as const;

export function getServiceBySlug(slug: string): ServiceCatalogItem | undefined {
  return ACTIVE_HOMECARE_SERVICES.find((s) => s.slug === slug);
}
