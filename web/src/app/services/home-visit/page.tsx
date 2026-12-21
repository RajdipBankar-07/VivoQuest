"use client";

import { ServiceDetailLayout } from "@/components/landing/ServiceDetailLayout";
import { useLanguage } from "@/i18n/LanguageContext";

export default function HomeVisitPage() {
  const { t } = useLanguage();
  const card = t.services.cards[1];
  return (
    <ServiceDetailLayout
      image={card.image}
      badge={card.badge}
      title={card.title}
      desc={card.desc}
      highlights={[
        "On-demand vitals checks, injections, IV care, and wound dressing",
        "Arrival verification handshake and timestamped visit logs",
        "Clear digital report uploaded right after every visit",
        "Transparent pricing with no hidden charges",
      ]}
    />
  );
}
