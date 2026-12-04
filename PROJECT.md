PROJECT: VivoQuest post-discharge home care platform.

GOAL (keep it very simple first, add features later):
Patient is discharged from hospital -> discharge summary is uploaded -> OCR/AI reads it and drafts a plan (visit schedule, medicines with timings, nutrition advice) -> DOCTOR reviews and approves on the website -> visits are proposed to nurse and patient -> both must accept -> nurse visits home and submits vitals, photos and notes from a mobile app -> data is saved in the EMR -> doctor, patient and family see the reports.

USERS AND WHERE THEY LOG IN:
- Admin: website dashboard (register patients, assign nurses, see all visits, set price per patient by number of visits, manage store products).
- Doctor: website only (approve plans, see reports).
- Nurse: mobile app (React Native, Android + iOS, one codebase).
- Patient: mobile app and website.
- Family: invited by the patient with consent, view-only reports, mobile app and website.

ARCHITECTURE:
Website and mobile app -> our Backend (the only door) -> CARE EMR (open source, github.com/ohcnetwork/care, self-hosted on our AWS, free).
Apps never call CARE directly.

DATA SPLIT:
- In CARE: patient, discharge documents, approved plan, vitals, observations, photos, doctor notes.
- In our own database: logins and roles, visit schedule and status, reminders, consent, store products, pricing.

HARD RULES:
1. AI output is always saved as DRAFT. Nothing reaches nurse, patient or family until the doctor approves it.
2. Medicine reminders are created only from the approved plan, exactly as written in the discharge summary.
3. A visit is CONFIRMED only when both nurse and patient accept. If either proposes a new time, it returns to PROPOSED and the other side is notified.
4. Role-based access everywhere. Family sees reports only with the patient's consent. Log every view and change.
5. Store: a web page with product cards linking to Amazon, Flipkart or third-party sites. The app opens this page. No own payment or delivery yet.
6. Do not build future features yet: wearables, WhatsApp, own payments, own delivery.

HOW TO WORK:
- Work on ONE phase at a time. Do only what the phase says.
- Keep the code simple and readable. Prefer the simplest solution.
- Before coding, tell me your plan in a few lines and ask if anything is unclear.
- Never assume CARE APIs work. Test them and show me the results.
- After each phase, tell me how to run it and how to test it.