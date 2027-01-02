"""Centralized Insurance Assist notification events, transactional outbox, email/push dispatch, and reminders."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import json
import logging
import smtplib
from typing import Any

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from .config import settings
from .models import (
    DeviceToken,
    InsuranceClaim,
    InsuranceDocumentRequest,
    InsuranceNotificationOutbox,
    InsurancePolicy,
    InsuranceRefund,
    InsuranceSettlement,
    Notification,
    NotificationPreference,
    Patient,
    User,
)

logger = logging.getLogger(__name__)
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

# All logical Phase 7 Insurance Assist events with EN / HI / MR localized templates.
# No raw backend status identifiers, no full policy numbers, no guaranteed settlement/credit claims.
INSURANCE_EVENTS: dict[str, dict[str, Any]] = {
    "insurance.policy.created": {
        "title_key": "insNotifPolicyAddedTitle",
        "message_key": "insNotifPolicyAddedBody",
        "urgent": False,
        "en": ("Insurance Policy Added", "Your insurance policy has been submitted to VivoQuest for verification."),
        "hi": ("बीमा पॉलिसी जोड़ी गई", "आपकी बीमा पॉलिसी सत्यापन के लिए VivoQuest को सबमिट कर दी गई है।"),
        "mr": ("विमा पॉलिसी जोडली", "तुमची विमा पॉलिसी पडताळणीसाठी VivoQuest कडे सादर करण्यात आली आहे."),
    },
    "insurance.policy.under_review": {
        "title_key": "insNotifPolicyReviewTitle",
        "message_key": "insNotifPolicyReviewBody",
        "urgent": False,
        "en": ("Insurance Policy Under Review", "Your insurance policy is currently being reviewed by our team."),
        "hi": ("बीमा पॉलिसी समीक्षाधीन है", "हमारी टीम द्वारा आपकी बीमा पॉलिसी की समीक्षा की जा रही है।"),
        "mr": ("विमा पॉलिसी पुनरावलोकनाखाली", "आमच्या टीमकडून तुमच्या विमा पॉलिसीची तपासणी सुरू आहे."),
    },
    "insurance.policy.verified": {
        "title_key": "insNotifPolicyVerifiedTitle",
        "message_key": "insNotifPolicyVerifiedBody",
        "urgent": False,
        "en": ("Insurance Policy Verified", "Your submitted insurance policy has been verified by VivoQuest."),
        "hi": ("बीमा पॉलिसी सत्यापित", "आपकी सबमिट की गई बीमा पॉलिसी VivoQuest द्वारा सत्यापित कर दी गई है।"),
        "mr": ("विमा पॉलिसी पडताळणी पूर्ण", "तुमची सादर केलेली विमा पॉलिसी VivoQuest ने पडताळली आहे."),
    },
    "insurance.policy.rejected": {
        "title_key": "insNotifPolicyRejectedTitle",
        "message_key": "insNotifPolicyRejectedBody",
        "urgent": True,
        "en": ("Insurance Policy Needs Attention", "Your submitted insurance policy could not be verified. Please review the details."),
        "hi": ("बीमा पॉलिसी पर ध्यान आवश्यक", "आपकी बीमा पॉलिसी सत्यापित नहीं हो सकी। कृपया विवरण जांचें।"),
        "mr": ("विमा पॉलिसीकडे लक्ष देणे आवश्यक", "तुमची विमा पॉलिसी पडताळली जाऊ शकली नाही. कृपया तपशील तपासा."),
    },
    "insurance.policy.expiring": {
        "title_key": "insNotifPolicyExpiringTitle",
        "message_key": "insNotifPolicyExpiringBody",
        "urgent": False,
        "en": ("Insurance Policy Expiring Soon", "Your registered insurance policy is approaching its expiry date."),
        "hi": ("बीमा पॉलिसी जल्द समाप्त हो रही है", "आपकी पंजीकृत बीमा पॉलिसी की समाप्ति तिथि निकट है।"),
        "mr": ("विमा पॉलिसी लवकरच संपत आहे", "तुमची नोंदवलेली विमा पॉलिसी संपण्याची तारीख जवळ आली आहे."),
    },
    "insurance.policy.expired": {
        "title_key": "insNotifPolicyExpiredTitle",
        "message_key": "insNotifPolicyExpiredBody",
        "urgent": False,
        "en": ("Insurance Policy Expired", "Your registered insurance policy has reached its expiry date."),
        "hi": ("बीमा पॉलिसी समाप्त हो गई", "आपकी पंजीकृत बीमा पॉलिसी की अवधि समाप्त हो गई है।"),
        "mr": ("विमा पॉलिसी मुदत संपली", "तुमच्या नोंदवलेल्या विमा पॉलिसीची मुदत संपली आहे."),
    },
    "insurance.consent.withdrawn": {
        "title_key": "insNotifConsentWithdrawnTitle",
        "message_key": "insNotifConsentWithdrawnBody",
        "urgent": True,
        "en": ("Insurance Consent Withdrawn", "Your insurance assistance consent withdrawal has been recorded."),
        "hi": ("बीमा सहमति वापस ली गई", "बीमा सहायता के लिए आपकी सहमति वापसी दर्ज कर ली गई है।"),
        "mr": ("विमा संमती मागे घेतली", "विमा सहाय्यासाठी तुमची संमती मागे घेतल्याची नोंद झाली आहे."),
    },
    "insurance.document.uploaded": {
        "title_key": "insNotifDocUploadedTitle",
        "message_key": "insNotifDocUploadedBody",
        "urgent": False,
        "en": ("Insurance Document Uploaded", "Your insurance document has been received for verification."),
        "hi": ("बीमा दस्तावेज़ अपलोड हुआ", "सत्यापन के लिए आपका बीमा दस्तावेज़ प्राप्त हो गया है।"),
        "mr": ("विमा दस्तऐवज अपलोड झाला", "पडताळणीसाठी तुमचा विमा दस्तऐवज प्राप्त झाला आहे."),
    },
    "insurance.document.verified": {
        "title_key": "insNotifDocsVerifiedTitle",
        "message_key": "insNotifDocsVerifiedBody",
        "urgent": False,
        "en": ("Insurance Documents Verified", "Your submitted insurance documents have been verified by VivoQuest."),
        "hi": ("बीमा दस्तावेज़ सत्यापित", "आपके सबमिट किए गए बीमा दस्तावेज़ VivoQuest द्वारा सत्यापित कर दिए गए हैं।"),
        "mr": ("विमा दस्तऐवज पडताळणी पूर्ण", "तुमचे सादर केलेले विमा दस्तऐवज VivoQuest ने पडताळले आहेत."),
    },
    "insurance.document.rejected": {
        "title_key": "insNotifDocRejectedTitle",
        "message_key": "insNotifDocRejectedBody",
        "urgent": True,
        "en": ("Insurance Document Needs Correction", "One or more insurance documents could not be verified. Please check Insurance Assist."),
        "hi": ("बीमा दस्तावेज़ में सुधार आवश्यक", "एक या अधिक बीमा दस्तावेज़ सत्यापित नहीं हो सके। कृपया बीमा सहायता देखें।"),
        "mr": ("विमा दस्तऐवजात दुरुस्ती आवश्यक", "एक किंवा अधिक विमा दस्तऐवज पडताळले जाऊ शकले नाहीत. कृपया विमा सहाय्य पहा."),
    },
    "insurance.document.additional_required": {
        "title_key": "insNotifAdditionalDocsTitle",
        "message_key": "insNotifAdditionalDocsBody",
        "urgent": True,
        "en": ("Additional Documents Required", "Please review the requested documents and upload them to continue your insurance claim."),
        "hi": ("अतिरिक्त दस्तावेज़ आवश्यक हैं", "कृपया मांगे गए दस्तावेज़ देखें और अपना बीमा दावा जारी रखने के लिए अपलोड करें।"),
        "mr": ("अतिरिक्त दस्तऐवज आवश्यक आहेत", "कृपया मागितलेले दस्तऐवज तपासा आणि तुमचा विमा दावा पुढे नेण्यासाठी अपलोड करा."),
    },
    "insurance.document.resubmitted": {
        "title_key": "insNotifDocResubmittedTitle",
        "message_key": "insNotifDocResubmittedBody",
        "urgent": False,
        "en": ("Requested Document Resubmitted", "Your updated insurance document has been submitted for verification."),
        "hi": ("मांगा गया दस्तावेज़ पुनः सबमिट किया गया", "आपका अपडेट किया गया बीमा दस्तावेज़ सत्यापन के लिए सबमिट कर दिया गया है।"),
        "mr": ("मागितलेला दस्तऐवज पुन्हा सादर केला", "तुमचा अद्ययावत विमा दस्तऐवज पडताळणीसाठी सादर केला आहे."),
    },
    "insurance.claim.created": {
        "title_key": "insNotifClaimCreatedTitle",
        "message_key": "insNotifClaimCreatedBody",
        "urgent": False,
        "en": ("Insurance Claim Created", "Your insurance claim {claim_number} has been created and queued for document review."),
        "hi": ("बीमा दावा बनाया गया", "आपका बीमा दावा {claim_number} बना दिया गया है और दस्तावेज़ समीक्षा के लिए कतार में है।"),
        "mr": ("विमा दावा तयार केला", "तुमचा विमा दावा {claim_number} तयार झाला असून दस्तऐवज तपासणीसाठी पाठवला आहे."),
    },
    "insurance.claim.ready_for_submission": {
        "title_key": "insNotifClaimReadyTitle",
        "message_key": "insNotifClaimReadyBody",
        "urgent": False,
        "en": ("Claim Package Ready", "Your insurance claim {claim_number} package is ready for insurer submission."),
        "hi": ("दावा पैकेज तैयार है", "आपका बीमा दावा {claim_number} पैकेज बीमा कंपनी को सबमिट करने के लिए तैयार है।"),
        "mr": ("दावा पॅकेज तयार आहे", "तुमचा विमा दावा {claim_number} विमा कंपनीकडे सादर करण्यासाठी तयार आहे."),
    },
    "insurance.claim.submitted_to_insurer": {
        "title_key": "insNotifClaimSubmittedTitle",
        "message_key": "insNotifClaimSubmittedBody",
        "urgent": False,
        "en": ("Insurance Claim Submitted", "Your insurance claim has been submitted to your insurer. You can track its status in Insurance Assist."),
        "hi": ("बीमा दावा सबमिट किया गया", "आपका बीमा दावा आपकी बीमा कंपनी को सबमिट कर दिया गया है। आप Insurance Assist में स्थिति देख सकते हैं।"),
        "mr": ("विमा दावा सादर केला", "तुमचा विमा दावा तुमच्या विमा कंपनीकडे सादर केला आहे. तुम्ही विमा सहाय्यमध्ये स्थिती पाहू शकता."),
    },
    "insurance.claim.under_review": {
        "title_key": "insNotifClaimUnderReviewTitle",
        "message_key": "insNotifClaimUnderReviewBody",
        "urgent": False,
        "en": ("Claim Under Insurer Review", "Your insurance claim {claim_number} is currently under review by your insurer."),
        "hi": ("दावा बीमा कंपनी की समीक्षा में है", "आपका बीमा दावा {claim_number} वर्तमान में आपकी बीमा कंपनी द्वारा समीक्षाधीन है।"),
        "mr": ("दावा विमा कंपनीच्या तपासणीखाली", "तुमचा विमा दावा {claim_number} सध्या विमा कंपनीकडून तपासला जात आहे."),
    },
    "insurance.claim.query_received": {
        "title_key": "insNotifClaimQueryTitle",
        "message_key": "insNotifClaimQueryBody",
        "urgent": True,
        "en": ("Insurer Query Received", "Your insurer has raised a query on claim {claim_number}. Please review the details."),
        "hi": ("बीमा कंपनी से प्रश्न प्राप्त हुआ", "आपकी बीमा कंपनी ने दावा {claim_number} पर एक प्रश्न पूछा है। कृपया विवरण देखें।"),
        "mr": ("विमा कंपनीची विचारणा आली आहे", "तुमच्या विमा कंपनीने दावा {claim_number} बाबत विचारणा केली आहे. कृपया तपशील पहा."),
    },
    "insurance.claim.additional_info_submitted": {
        "title_key": "insNotifClaimInfoSubmittedTitle",
        "message_key": "insNotifClaimInfoSubmittedBody",
        "urgent": False,
        "en": ("Additional Claim Information Submitted", "Your response for claim {claim_number} has been sent to the insurer."),
        "hi": ("अतिरिक्त दावा जानकारी सबमिट की गई", "दावा {claim_number} के लिए आपका उत्तर बीमा कंपनी को भेज दिया गया है।"),
        "mr": ("दाव्याची अतिरिक्त माहिती सादर केली", "दावा {claim_number} साठी तुमचे उत्तर विमा कंपनीकडे पाठवले आहे."),
    },
    "insurance.claim.approved": {
        "title_key": "insNotifClaimApprovedTitle",
        "message_key": "insNotifClaimApprovedBody",
        "urgent": False,
        "en": ("Insurance Claim Approved", "Your insurer has approved your claim. Settlement is awaited."),
        "hi": ("बीमा दावा स्वीकृत", "आपकी बीमा कंपनी ने आपका दावा स्वीकृत कर दिया है। भुगतान प्राप्त होना बाकी है।"),
        "mr": ("विमा दावा मंजूर", "तुमच्या विमा कंपनीने तुमचा दावा मंजूर केला आहे. विम्याची रक्कम मिळणे अद्याप बाकी आहे."),
    },
    "insurance.claim.partially_approved": {
        "title_key": "insNotifClaimPartialTitle",
        "message_key": "insNotifClaimPartialBody",
        "urgent": False,
        "en": ("Insurance Claim Partially Approved", "Your insurer has approved part of your claim. Please review your claim details."),
        "hi": ("बीमा दावा आंशिक रूप से स्वीकृत", "आपकी बीमा कंपनी ने आपके दावे का एक हिस्सा स्वीकृत किया है। कृपया अपने दावे का विवरण देखें।"),
        "mr": ("विमा दावा अंशतः मंजूर", "तुमच्या विमा कंपनीने तुमच्या दाव्याचा काही भाग मंजूर केला आहे. कृपया दाव्याचा तपशील पहा."),
    },
    "insurance.claim.rejected": {
        "title_key": "insNotifClaimRejectedTitle",
        "message_key": "insNotifClaimRejectedBody",
        "urgent": True,
        "en": ("Insurance Claim Update", "Your insurer has declined your claim. Please review the details and contact support if needed."),
        "hi": ("बीमा दावा अपडेट", "आपकी बीमा कंपनी ने आपका दावा अस्वीकार कर दिया है। कृपया विवरण देखें और आवश्यकता होने पर सहायता से संपर्क करें।"),
        "mr": ("विमा दावा अपडेट", "तुमच्या विमा कंपनीने तुमचा दावा नाकारला आहे. कृपया तपशील पहा आणि गरज असल्यास मदतीशी संपर्क साधा."),
    },
    "insurance.claim.withdrawal_requested": {
        "title_key": "insNotifClaimWithdrawReqTitle",
        "message_key": "insNotifClaimWithdrawReqBody",
        "urgent": False,
        "en": ("Claim Withdrawal Requested", "Your withdrawal request for claim {claim_number} has been received."),
        "hi": ("दावा वापसी अनुरोध प्राप्त", "दावा {claim_number} वापस लेने का आपका अनुरोध प्राप्त हो गया है।"),
        "mr": ("दावा मागे घेण्याची विनंती प्राप्त", "दावा {claim_number} मागे घेण्याची तुमची विनंती प्राप्त झाली आहे."),
    },
    "insurance.claim.withdrawn": {
        "title_key": "insNotifClaimWithdrawnTitle",
        "message_key": "insNotifClaimWithdrawnBody",
        "urgent": False,
        "en": ("Insurance Claim Withdrawn", "Your insurance claim {claim_number} has been withdrawn."),
        "hi": ("बीमा दावा वापस लिया गया", "आपका बीमा दावा {claim_number} वापस ले लिया गया है।"),
        "mr": ("विमा दावा मागे घेतला", "तुमचा विमा दावा {claim_number} मागे घेण्यात आला आहे."),
    },
    "insurance.claim.closed": {
        "title_key": "insNotifClaimClosedTitle",
        "message_key": "insNotifClaimClosedBody",
        "urgent": False,
        "en": ("Insurance Claim Closed", "Your insurance claim {claim_number} has been closed."),
        "hi": ("बीमा दावा बंद किया गया", "आपका बीमा दावा {claim_number} बंद कर दिया गया है।"),
        "mr": ("विमा दावा बंद केला", "तुमचा विमा दावा {claim_number} बंद करण्यात आला आहे."),
    },
    "insurance.settlement.recorded": {
        "title_key": "insNotifSettlementRecordedTitle",
        "message_key": "insNotifSettlementRecordedBody",
        "urgent": False,
        "en": ("Insurance Settlement Update", "Settlement information has been recorded and is awaiting verification."),
        "hi": ("बीमा निपटान अपडेट", "निपटान की जानकारी दर्ज की गई है और सत्यापन की प्रतीक्षा है।"),
        "mr": ("विमा सेटलमेंट अपडेट", "सेटलमेंटची माहिती नोंदवली आहे आणि पडताळणी प्रलंबित आहे."),
    },
    "insurance.settlement.verification_pending": {
        "title_key": "insNotifSettlementVerifyPendingTitle",
        "message_key": "insNotifSettlementVerifyPendingBody",
        "urgent": False,
        "en": ("Settlement Verification Pending", "Settlement receipt for claim {claim_number} is awaiting independent verification."),
        "hi": ("निपटान सत्यापन लंबित", "दावा {claim_number} के लिए निपटान रसीद स्वतंत्र सत्यापन की प्रतीक्षा में है।"),
        "mr": ("सेटलमेंट पडताळणी प्रलंबित", "दावा {claim_number} साठी सेटलमेंट पावती स्वतंत्र पडताळणीच्या प्रतीक्षेत आहे."),
    },
    "insurance.settlement.verified": {
        "title_key": "insNotifSettlementVerifiedTitle",
        "message_key": "insNotifSettlementVerifiedBody",
        "urgent": False,
        "en": ("Insurance Settlement Verified", "Your insurance settlement has been verified. Any eligible refund will follow the applicable approval process."),
        "hi": ("बीमा निपटान सत्यापित", "आपका बीमा निपटान सत्यापित हो गया है। कोई भी पात्र रिफंड लागू अनुमोदन प्रक्रिया के अनुसार होगा।"),
        "mr": ("विमा सेटलमेंट पडताळणी पूर्ण", "तुमचे विमा सेटलमेंट पडताळले गेले आहे. पात्र परतावा लागू मंजुरी प्रक्रियेनुसार दिला जाईल."),
    },
    "insurance.settlement.partially_received": {
        "title_key": "insNotifSettlementPartialTitle",
        "message_key": "insNotifSettlementPartialBody",
        "urgent": False,
        "en": ("Partial Insurance Settlement Verified", "A partial insurance settlement has been verified. Any eligible refund will follow the applicable approval process."),
        "hi": ("आंशिक बीमा निपटान सत्यापित", "आंशिक बीमा निपटान सत्यापित हो गया है। पात्र रिफंड लागू अनुमोदन प्रक्रिया के अनुसार होगा।"),
        "mr": ("अंशतः विमा सेटलमेंट पडताळले", "अंशतः विमा सेटलमेंट पडताळले गेले आहे. पात्र परतावा लागू मंजुरी प्रक्रियेनुसार दिला जाईल."),
    },
    "insurance.settlement.fully_received": {
        "title_key": "insNotifSettlementFullTitle",
        "message_key": "insNotifSettlementFullBody",
        "urgent": False,
        "en": ("Insurance Settlement Verified", "Your insurance settlement has been verified. Any eligible refund will follow the applicable approval process."),
        "hi": ("बीमा निपटान सत्यापित", "आपका बीमा निपटान सत्यापित हो गया है। कोई भी पात्र रिफंड लागू अनुमोदन प्रक्रिया के अनुसार होगा।"),
        "mr": ("विमा सेटलमेंट पडताळणी पूर्ण", "तुमचे विमा सेटलमेंट पडताळले गेले आहे. पात्र परतावा लागू मंजुरी प्रक्रियेनुसार दिला जाईल."),
    },
    "insurance.settlement.paid_directly_to_patient": {
        "title_key": "insNotifDirectSettlementTitle",
        "message_key": "insNotifDirectSettlementBody",
        "urgent": False,
        "en": ("Insurance Settlement Update", "Your insurer has recorded a settlement directly to you. VivoQuest will not issue an additional refund for the same settlement."),
        "hi": ("बीमा निपटान अपडेट", "आपकी बीमा कंपनी ने सीधे आपको भुगतान दर्ज किया है। VivoQuest उसी निपटान के लिए अतिरिक्त रिफंड जारी नहीं करेगा।"),
        "mr": ("विमा सेटलमेंट अपडेट", "तुमच्या विमा कंपनीने थेट तुम्हाला पेमेंट नोंदवले आहे. VivoQuest त्याच सेटलमेंटसाठी अतिरिक्त परतावा देणार नाही."),
    },
    "insurance.settlement.reconciliation_required": {
        "title_key": "insNotifSettlementReconTitle",
        "message_key": "insNotifSettlementReconBody",
        "urgent": True,
        "en": ("Settlement Verification Review", "Settlement record for claim {claim_number} requires reconciliation review."),
        "hi": ("निपटान सत्यापन समीक्षा", "दावा {claim_number} के निपटान रिकॉर्ड के लिए मिलान समीक्षा आवश्यक है।"),
        "mr": ("सेटलमेंट पडताळणी तपासणी", "दावा {claim_number} च्या सेटलमेंट नोंदीसाठी ताळमेळ तपासणी आवश्यक आहे."),
    },
    "insurance.refund.eligible": {
        "title_key": "insNotifRefundEligibleTitle",
        "message_key": "insNotifRefundEligibleBody",
        "urgent": False,
        "en": ("Eligible Refund Ready for Review", "Verified settlement funds are eligible for refund review on claim {claim_number}."),
        "hi": ("पात्र रिफंड समीक्षा के लिए तैयार", "दावा {claim_number} पर सत्यापित निपटान राशि रिफंड समीक्षा के लिए पात्र है।"),
        "mr": ("पात्र परतावा तपासणीसाठी तयार", "दावा {claim_number} वरील पडताळलेली सेटलमेंट रक्कम परतावा तपासणीसाठी पात्र आहे."),
    },
    "insurance.refund.approval_required": {
        "title_key": "insNotifRefundApprovalReqTitle",
        "message_key": "insNotifRefundApprovalReqBody",
        "urgent": False,
        "en": ("Refund Approval Required", "A refund intent for claim {claim_number} is awaiting independent financial approval."),
        "hi": ("रिफंड अनुमोदन आवश्यक", "दावा {claim_number} के लिए एक रिफंड प्रस्ताव स्वतंत्र वित्तीय अनुमोदन की प्रतीक्षा में है।"),
        "mr": ("परतावा मंजुरी आवश्यक", "दावा {claim_number} साठी परतावा प्रस्ताव स्वतंत्र आर्थिक मंजुरीच्या प्रतीक्षेत आहे."),
    },
    "insurance.refund.approved": {
        "title_key": "insNotifRefundApprovedTitle",
        "message_key": "insNotifRefundApprovedBody",
        "urgent": False,
        "en": ("Insurance Refund Approved", "Your eligible insurance refund has been approved for processing."),
        "hi": ("बीमा रिफंड स्वीकृत", "आपका पात्र बीमा रिफंड प्रोसेसिंग के लिए स्वीकृत हो गया है।"),
        "mr": ("विमा परतावा मंजूर", "तुमचा पात्र विमा परतावा प्रक्रियेसाठी मंजूर झाला आहे."),
    },
    "insurance.refund.initiated": {
        "title_key": "insNotifRefundInitiatedTitle",
        "message_key": "insNotifRefundInitiatedBody",
        "urgent": False,
        "en": ("Insurance Refund Initiated", "Your eligible insurance refund has been initiated. You can track its progress in Payments and Refunds."),
        "hi": ("बीमा रिफंड शुरू किया गया", "आपका पात्र बीमा रिफंड शुरू कर दिया गया है। आप Payments and Refunds में प्रगति देख सकते हैं।"),
        "mr": ("विमा परतावा सुरू केला", "तुमचा पात्र विमा परतावा सुरू करण्यात आला आहे. तुम्ही पेमेंट आणि परतावा मध्ये प्रगती पाहू शकता."),
    },
    "insurance.refund.processing": {
        "title_key": "insNotifRefundProcessingTitle",
        "message_key": "insNotifRefundProcessingBody",
        "urgent": False,
        "en": ("Insurance Refund Processing", "Your eligible insurance refund is currently being processed by the payment gateway."),
        "hi": ("बीमा रिफंड प्रोसेसिंग में है", "आपका पात्र बीमा रिफंड वर्तमान में पेमेंट गेटवे द्वारा प्रोसेस किया जा रहा है।"),
        "mr": ("विमा परतावा प्रक्रियेत आहे", "तुमचा पात्र विमा परतावा सध्या पेमेंट गेटवेद्वारे प्रक्रिया केला जात आहे."),
    },
    "insurance.refund.processed": {
        "title_key": "insNotifRefundProcessedTitle",
        "message_key": "insNotifRefundProcessedBody",
        "urgent": True,
        "en": ("Insurance Refund Processed", "Your insurance refund has been processed by the payment gateway. Bank credit may take additional time."),
        "hi": ("बीमा रिफंड प्रोसेस हो गया", "पेमेंट गेटवे द्वारा आपका बीमा रिफंड प्रोसेस कर दिया गया है। बैंक खाते में जमा होने में अतिरिक्त समय लग सकता है।"),
        "mr": ("विमा परतावा प्रक्रिया पूर्ण", "पेमेंट गेटवेद्वारे तुमचा विमा परतावा पूर्ण झाला आहे. बँक खात्यात जमा होण्यासाठी अतिरिक्त वेळ लागू शकतो."),
    },
    "insurance.refund.failed": {
        "title_key": "insNotifRefundFailedTitle",
        "message_key": "insNotifRefundFailedBody",
        "urgent": True,
        "en": ("Insurance Refund Update", "Your refund could not be completed automatically. VivoQuest is reviewing it and will update you."),
        "hi": ("बीमा रिफंड अपडेट", "आपका रिफंड स्वचालित रूप से पूरा नहीं हो सका। VivoQuest इसकी समीक्षा कर रहा है और आपको अपडेट करेगा।"),
        "mr": ("विमा परतावा अपडेट", "तुमचा परतावा आपोआप पूर्ण होऊ शकला नाही. VivoQuest याची तपासणी करत असून तुम्हाला कळवेल."),
    },
    "insurance.refund.reconciliation_required": {
        "title_key": "insNotifRefundReconTitle",
        "message_key": "insNotifRefundReconBody",
        "urgent": True,
        "en": ("Insurance Refund Update", "Your refund requires additional verification. VivoQuest will update you when its status is confirmed."),
        "hi": ("बीमा रिफंड अपडेट", "आपके रिफंड के लिए अतिरिक्त सत्यापन आवश्यक है। स्थिति की पुष्टि होने पर VivoQuest आपको अपडेट करेगा।"),
        "mr": ("विमा परतावा अपडेट", "तुमच्या परताव्यासाठी अतिरिक्त पडताळणी आवश्यक आहे. स्थिती निश्चित झाल्यावर VivoQuest तुम्हाला कळवेल."),
    },
}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_lang(lang: str | None) -> str:
    val = (lang or "en").strip().lower()
    return val if val in ("en", "hi", "mr") else "en"


def render_event_text(event_type: str, lang: str = "en", params: dict[str, Any] | None = None) -> tuple[str, str]:
    spec = INSURANCE_EVENTS.get(event_type)
    if not spec:
        return ("VivoQuest Insurance Update", "You have a new insurance update in VivoQuest.")
    l = _normalize_lang(lang)
    title_tpl, body_tpl = spec.get(l) or spec["en"]
    safe_params = {k: str(v) for k, v in (params or {}).items() if v is not None}
    try:
        title = title_tpl.format(**safe_params)
    except Exception:
        title = title_tpl
    try:
        body = body_tpl.format(**safe_params)
    except Exception:
        body = body_tpl
    return title, body


def _send_insurance_email_msg(*, to_email: str, full_name: str, subject: str, title: str, body_text: str, claim_ref: str = "") -> bool:
    """Send branded VivoQuest insurance email (never attaches documents or exposes full policy/bank numbers)."""
    app_url = (settings.web_portal_url or "https://vivoquest.com").rstrip("/")
    ref_line = f"Reference: {claim_ref}\n" if claim_ref else ""
    text_body = (
        f"Hello {full_name or 'Valued Member'},\n\n"
        f"{title}\n"
        f"{body_text}\n\n"
        f"{ref_line}"
        f"Open VivoQuest to review details: {app_url}/patient\n\n"
        f"Privacy Notice: For your security, full policy numbers, bank details, and medical documents are never sent by email.\n"
        f"Need help? Contact VivoQuest Care Support inside the app.\n"
        f"— VivoQuest Care Team\n"
    )
    html_body = f"""<!doctype html>
<html><body style="margin:0;padding:24px;background:#F4F2FA;font-family:Arial,sans-serif;color:#1F1638;">
<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E5DDF8;">
  <div style="background:#4F31AE;padding:20px 24px;color:#FFFFFF;">
    <div style="font-size:18px;font-weight:700;letter-spacing:0.2px;">VivoQuest Insurance Assist</div>
    <div style="font-size:12px;opacity:0.88;margin-top:4px;">Care, closer to home</div>
  </div>
  <div style="padding:24px;">
    <p style="margin:0 0 12px;font-size:14px;">Hello {full_name or 'Valued Member'},</p>
    <h2 style="margin:0 0 10px;font-size:17px;color:#4F31AE;">{title}</h2>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#2E254D;">{body_text}</p>
    {f'<p style="margin:0 0 16px;font-size:13px;color:#5A4E82;"><strong>Reference:</strong> {claim_ref}</p>' if claim_ref else ''}
    <a href="{app_url}/patient" style="display:inline-block;background:#4F31AE;color:#FFFFFF;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:600;">Open VivoQuest</a>
    <hr style="border:none;border-top:1px solid #EEE9FA;margin:20px 0;" />
    <p style="margin:0;font-size:11px;color:#6E648F;line-height:1.45;">
      Privacy Notice: Full policy numbers, bank account details, and medical documents are never included in emails.
      Contact VivoQuest Care Support inside the app if you need assistance.
    </p>
  </div>
</div>
</body></html>"""

    host = (settings.smtp_host or "").strip()
    is_prod = (settings.env or "development").strip().lower() == "production"
    if not host:
        if not is_prod:
            print(
                f"\n[VIVOQUEST DEV INSURANCE EMAIL] To={to_email} | Subject={subject} | Ref={claim_ref}\n{body_text}\n",
                flush=True,
            )
            return True
        return False

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from_email or "no-reply@vivoquest.com"
    msg["To"] = to_email
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    with smtplib.SMTP(host, int(settings.smtp_port or 587), timeout=10) as server:
        if settings.smtp_use_tls:
            server.starttls()
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(msg)
    return True


def emit_insurance_event(
    db: Session,
    *,
    event_type: str,
    event_ref: str,
    recipients: list[tuple[User, str]],
    entity_type: str = "",
    entity_id: int | None = None,
    navigation_target: str = "",
    template_params: dict[str, Any] | None = None,
    admin_text_override: str | None = None,
) -> list[Notification]:
    """Persist in-app notifications and outbox rows inside the caller's active DB transaction."""
    spec = INSURANCE_EVENTS.get(event_type, {})
    urgent = bool(spec.get("urgent", False))
    created: list[Notification] = []
    seen_uids: set[int] = set()

    for user, role_label in recipients:
        if not user or not user.id or not user.is_active or user.id in seen_uids:
            continue
        seen_uids.add(user.id)

        pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
        lang = _normalize_lang(pref.preferred_language if pref else "en")
        allow_in_app = True if urgent else (pref.insurance_in_app if pref else True)
        allow_email = True if urgent else (pref.insurance_email if pref else True)
        allow_push = True if urgent else (pref.insurance_push if pref else True)

        title, body = render_event_text(event_type, lang, template_params)
        display_text = admin_text_override if (role_label == "admin" and admin_text_override) else f"{title}: {body}"

        notif_row: Notification | None = None
        if allow_in_app:
            in_app_dedup = f"{event_type}:{event_ref}:{user.id}:in_app"
            existing = db.query(Notification).filter(Notification.dedup_key == in_app_dedup).first()
            if not existing:
                notif_row = Notification(
                    user_id=user.id,
                    text=display_text,
                    category="insurance",
                    event_type=event_type,
                    title=title,
                    title_key=str(spec.get("title_key") or ""),
                    message_key=str(spec.get("message_key") or ""),
                    template_params_json=json.dumps(template_params or {}, default=str),
                    entity_type=entity_type,
                    entity_id=entity_id,
                    navigation_target=navigation_target,
                    dedup_key=in_app_dedup,
                )
                db.add(notif_row)
                db.flush()
                created.append(notif_row)

        if role_label != "admin":
            claim_ref = str((template_params or {}).get("claim_number") or "")
            if allow_email and (user.email or "").strip():
                email_dedup = f"{event_type}:{event_ref}:{user.id}:email"
                if not db.query(InsuranceNotificationOutbox.id).filter(InsuranceNotificationOutbox.dedup_key == email_dedup).first():
                    db.add(
                        InsuranceNotificationOutbox(
                            notification_id=notif_row.id if notif_row else None,
                            recipient_user_id=user.id,
                            recipient_role=role_label,
                            channel="email",
                            event_type=event_type,
                            event_ref=event_ref,
                            dedup_key=email_dedup,
                            language=lang,
                            payload_json=json.dumps(
                                {
                                    "to_email": user.email,
                                    "full_name": user.full_name or "",
                                    "subject": "VivoQuest Insurance Assist Update",
                                    "title": title,
                                    "body": body,
                                    "claim_ref": claim_ref,
                                }
                            ),
                            status="pending",
                        )
                    )
                    db.flush()

            if allow_push:
                push_dedup = f"{event_type}:{event_ref}:{user.id}:push"
                if not db.query(InsuranceNotificationOutbox.id).filter(InsuranceNotificationOutbox.dedup_key == push_dedup).first():
                    # Privacy-preserving lock-screen payload: never include amounts, policy numbers, or clinical info
                    db.add(
                        InsuranceNotificationOutbox(
                            notification_id=notif_row.id if notif_row else None,
                            recipient_user_id=user.id,
                            recipient_role=role_label,
                            channel="push",
                            event_type=event_type,
                            event_ref=event_ref,
                            dedup_key=push_dedup,
                            language=lang,
                            payload_json=json.dumps(
                                {
                                    "title": "VivoQuest Insurance Update",
                                    "body": "You have a new update. Open VivoQuest to view the details.",
                                    "data": {
                                        "type": "insurance",
                                        "entity_type": entity_type,
                                        "entity_id": entity_id,
                                        "route": navigation_target,
                                    },
                                }
                            ),
                            status="pending",
                        )
                    )
                    db.flush()
    return created


def dispatch_pending_outbox(db: Session, limit: int = 50) -> dict[str, int]:
    """Dispatch pending/retry_scheduled outbox items after DB commit with bounded retries and token cleanup."""
    now = _utcnow()
    rows = (
        db.query(InsuranceNotificationOutbox)
        .filter(
            InsuranceNotificationOutbox.status.in_(("pending", "retry_scheduled")),
            InsuranceNotificationOutbox.next_retry_at <= now,
        )
        .order_by(InsuranceNotificationOutbox.id.asc())
        .limit(limit)
        .with_for_update(skip_locked=True)
        .all()
    )
    sent_count = 0
    failed_count = 0
    for row in rows:
        row.status = "processing"
        row.attempt_count = int(row.attempt_count or 0) + 1
        try:
            payload = json.loads(row.payload_json or "{}")
            if row.channel == "email":
                ok = _send_insurance_email_msg(
                    to_email=str(payload.get("to_email") or ""),
                    full_name=str(payload.get("full_name") or ""),
                    subject=str(payload.get("subject") or "VivoQuest Insurance Assist Update"),
                    title=str(payload.get("title") or "VivoQuest Insurance Update"),
                    body_text=str(payload.get("body") or ""),
                    claim_ref=str(payload.get("claim_ref") or ""),
                )
                if not ok:
                    raise RuntimeError("SMTP not configured in production")
            elif row.channel == "push":
                tokens = [t.token for t in db.query(DeviceToken).filter(DeviceToken.user_id == row.recipient_user_id).all() if t.token]
                if tokens and (settings.push_provider or "none").strip().lower() == "expo":
                    headers = {"Accept": "application/json", "Content-Type": "application/json"}
                    if settings.expo_access_token:
                        headers["Authorization"] = f"Bearer {settings.expo_access_token}"
                    messages = [
                        {
                            "to": tok,
                            "sound": "default",
                            "title": str(payload.get("title") or "VivoQuest Insurance Update"),
                            "body": str(payload.get("body") or "You have a new update. Open VivoQuest to view the details."),
                            "data": payload.get("data") or {},
                        }
                        for tok in tokens
                    ]
                    resp = httpx.post(EXPO_PUSH_URL, json=messages, headers=headers, timeout=8.0)
                    if resp.status_code >= 400:
                        raise RuntimeError(f"Expo push HTTP {resp.status_code}")
                    resp_data = resp.json().get("data") if isinstance(resp.json(), dict) else []
                    if isinstance(resp_data, list):
                        for tok, ticket in zip(tokens, resp_data):
                            if isinstance(ticket, dict) and ticket.get("status") == "error":
                                err_code = str((ticket.get("details") or {}).get("error") or "")
                                if err_code == "DeviceNotRegistered":
                                    db.query(DeviceToken).filter(
                                        DeviceToken.user_id == row.recipient_user_id,
                                        DeviceToken.token == tok,
                                    ).delete(synchronize_session=False)
            row.status = "sent"
            row.sent_at = now
            row.last_error = ""
            sent_count += 1
        except Exception as exc:
            err_str = str(exc)[:400]
            row.last_error = err_str
            if row.attempt_count >= int(row.max_attempts or 3):
                row.status = "permanently_failed"
            else:
                backoff_sec = 60 * (2 ** max(0, row.attempt_count - 1))
                row.status = "retry_scheduled"
                row.next_retry_at = now + timedelta(seconds=backoff_sec)
            failed_count += 1
    db.commit()
    return {"sent": sent_count, "failed": failed_count}


def run_insurance_reminders(db: Session) -> int:
    """Emit controlled, deduplicated reminders for expiring policies, open doc requests, query deadlines, and recon."""
    now = _utcnow()
    today_iso = now.date().isoformat()
    in_14d_iso = (now.date() + timedelta(days=14)).isoformat()
    emitted = 0

    # 1. Expiring policies (within 14 days, still active & verified)
    exp_policies = (
        db.query(InsurancePolicy)
        .filter(
            InsurancePolicy.is_active.is_(True),
            InsurancePolicy.expiry_date != "",
            InsurancePolicy.expiry_date >= today_iso,
            InsurancePolicy.expiry_date <= in_14d_iso,
        )
        .all()
    )
    for pol in exp_policies:
        pat = db.query(Patient).filter(Patient.id == pol.patient_id).first()
        u = db.query(User).filter(User.id == pat.patient_user_id).first() if pat and pat.patient_user_id else None
        if u:
            res = emit_insurance_event(
                db,
                event_type="insurance.policy.expiring",
                event_ref=f"pol_exp_{pol.id}_{pol.expiry_date}",
                recipients=[(u, "patient")],
                entity_type="insurance_policy",
                entity_id=pol.id,
                navigation_target=f"insurance_policies:{pol.id}",
            )
            emitted += len(res)

    # 2. Pending additional document requests (> 24h open; stops automatically when fulfilled/cancelled)
    cutoff_24h = now - timedelta(hours=24)
    open_reqs = (
        db.query(InsuranceDocumentRequest)
        .filter(
            InsuranceDocumentRequest.status == "open",
            InsuranceDocumentRequest.created_at <= cutoff_24h,
        )
        .all()
    )
    for req in open_reqs:
        pat = db.query(Patient).filter(Patient.id == req.patient_id).first()
        u = db.query(User).filter(User.id == pat.patient_user_id).first() if pat and pat.patient_user_id else None
        if u:
            res = emit_insurance_event(
                db,
                event_type="insurance.document.additional_required",
                event_ref=f"doc_req_rem_{req.id}_{today_iso}",
                recipients=[(u, "patient")],
                entity_type="insurance_doc_request",
                entity_id=req.id,
                navigation_target=f"insurance_documents:{req.policy_id or ''}:{req.claim_id or ''}",
            )
            emitted += len(res)

    # 3. Admin reminders for settlements awaiting verification (>24h) and refunds requiring reconciliation (>6h)
    admins = (
        db.query(User)
        .filter(User.is_active.is_(True), User.role_id.isnot(None))
        .all()
    )
    admin_recips = [(a, "admin") for a in admins if a.role and a.role.name == "admin"]
    if admin_recips:
        pending_stl = (
            db.query(InsuranceSettlement)
            .filter(
                InsuranceSettlement.verification_status == "verification_pending",
                InsuranceSettlement.created_at <= cutoff_24h,
            )
            .all()
        )
        for stl in pending_stl:
            res = emit_insurance_event(
                db,
                event_type="insurance.settlement.verification_pending",
                event_ref=f"stl_rem_{stl.id}_{today_iso}",
                recipients=admin_recips,
                entity_type="insurance_settlement",
                entity_id=stl.id,
                navigation_target="/admin/insurance/settlements",
                template_params={"claim_number": f"Claim #{stl.claim_id}"},
                admin_text_override=f"Insurance settlement {stl.settlement_ref} for Claim #{stl.claim_id} awaits verification.",
            )
            emitted += len(res)

        cutoff_6h = now - timedelta(hours=6)
        recon_refs = (
            db.query(InsuranceRefund)
            .filter(
                InsuranceRefund.status == "reconciliation_required",
                InsuranceRefund.updated_at <= cutoff_6h,
            )
            .all()
        )
        for rf in recon_refs:
            res = emit_insurance_event(
                db,
                event_type="insurance.refund.reconciliation_required",
                event_ref=f"ref_recon_rem_{rf.id}_{today_iso}",
                recipients=admin_recips,
                entity_type="insurance_refund",
                entity_id=rf.id,
                navigation_target="/admin/insurance/refunds",
                admin_text_override=f"Insurance refund {rf.refund_ref} requires gateway reconciliation.",
            )
            emitted += len(res)

    db.commit()
    return emitted
