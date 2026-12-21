"use client";

import { ServiceDetailLayout } from "@/components/landing/ServiceDetailLayout";
import { useLanguage } from "@/i18n/LanguageContext";

export default function LongTermCarePage() {
  const { t } = useLanguage();
  const card = t.services.cards[0];
  return (
    <ServiceDetailLayout
      image={card.image}
      badge={card.badge}
      title={card.title}
      desc={card.desc}
      highlights={[
        "Dedicated verified nurse assigned for continuity of care",
        "Structured daily vitals, medication tracking, and care checklists",
        "Real-time visit reports shared with family members",
        "Doctor oversight with fast escalation for abnormal readings",
      ]}
    />
  );
}
