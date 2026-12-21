"use client";

import { ServiceDetailLayout } from "@/components/landing/ServiceDetailLayout";
import { useLanguage } from "@/i18n/LanguageContext";

export default function HospitalDischargePage() {
  const { t } = useLanguage();
  const card = t.services.cards[2];
  return (
    <ServiceDetailLayout
      image={card.image}
      badge={card.badge}
      title={card.title}
      desc={card.desc}
      highlights={[
        "Guided first-30-days recovery plan tailored from discharge notes",
        "Medication schedules and daily adherence check-ins",
        "Early warning alerts routed to the supervising physician",
        "Seamless coordination between family, nurse, and doctor",
      ]}
    />
  );
}
