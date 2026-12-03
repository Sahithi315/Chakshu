import React, { useState, useRef, useEffect } from 'react';
import GuidedIntake, { DictationButton } from './GuidedIntake';
import {
  User, ClipboardList, Upload, Camera, CheckCircle2, Sparkles,
  ArrowRight, ShieldCheck, AlertCircle, RefreshCw, X, Plus, FileText,
  Image as ImageIcon, Copy, Check, UserPlus, History, KeyRound, Search,
  MessageCircle
} from 'lucide-react';
import ChatIntake from './ChatIntake';

const FLOW_KEY = 'chakshu_patient_encounter';
const PATIENT_UI_TRANSLATIONS = {
  hi: {
    'Patient OPD Check-In': 'मरीज ओपीडी चेक-इन',
    'Smart Clinical Chatbot & Report Analysis': 'स्मार्ट क्लिनिकल चैटबॉट और रिपोर्ट विश्लेषण',
    '🌐 Language:': '🌐 भाषा:',
    '1. Register / Check-in': '1. पंजीकरण / चेक-इन',
    '2. Intake Questions': '2. स्वास्थ्य संबंधी प्रश्न',
    '3. Reports & Summary': '3. रिपोर्ट और सारांश',
    'Registration Successful!': 'पंजीकरण सफल हुआ!',
    'Your Permanent Patient ID (MRN) has been assigned:': 'आपकी स्थायी मरीज आईडी (MRN) जारी की गई है:',
    'Copy Patient ID': 'मरीज आईडी कॉपी करें',
    'Copied!': 'कॉपी हो गया!',
    'Please save this ID!': 'कृपया इस आईडी को सुरक्षित रखें!',
    'Continue to Clinical Intake Questions': 'स्वास्थ्य संबंधी प्रश्नों पर जाएँ',
    'A. New Patient Registration': 'A. नए मरीज का पंजीकरण',
    'B. Returning Patient Check-in': 'B. पुराने मरीज का चेक-इन',
    'New Patient Registration': 'नए मरीज का पंजीकरण',
    'Returning Patient Quick Check-in': 'पुराने मरीज का त्वरित चेक-इन',
    'Mobile Phone Number (10 digits) *': 'मोबाइल नंबर (10 अंक) *',
    'Full Name *': 'पूरा नाम *',
    'Age *': 'उम्र *',
    'Gender *': 'लिंग *',
    'Select gender': 'लिंग चुनें',
    'Male': 'पुरुष',
    'Female': 'महिला',
    'Other': 'अन्य',
    'Registering...': 'पंजीकरण हो रहा है…',
    'Generate Patient ID & Issue OPD Token': 'मरीज आईडी बनाएँ और ओपीडी टोकन जारी करें',
    'Permanent Patient ID (MRN) *': 'स्थायी मरीज आईडी (MRN) *',
    'Registered Mobile Number (Identity Verification) *': 'पंजीकृत मोबाइल नंबर (पहचान सत्यापन) *',
    'Verifying Identity...': 'पहचान सत्यापित हो रही है…',
    'Verify & Continue to Intake Questions': 'सत्यापित करें और स्वास्थ्य प्रश्नों पर जाएँ',
    'Step 2: Clinical Intake Questionnaire': 'चरण 2: स्वास्थ्य संबंधी प्रश्न',
    'Standard Intake Form': 'सामान्य जानकारी फ़ॉर्म',
    'Switch to Chatbot': 'चैटबॉट पर जाएँ',
    'Describe why you came to the hospital': 'बताएँ कि आप अस्पताल क्यों आए हैं',
    'Type or speak in your preferred language.': 'अपनी पसंदीदा भाषा में लिखें या बोलें।',
    'Microphone language': 'माइक्रोफ़ोन की भाषा',
    'Your browser may use an online speech service. Review the text before continuing.': 'आपका ब्राउज़र ऑनलाइन वाक् सेवा का उपयोग कर सकता है। आगे बढ़ने से पहले लिखे हुए पाठ की जाँच करें।',
    'Fill in English visit reason': 'अंग्रेज़ी में आने का कारण लिखें',
    'Creating summary…': 'अंग्रेज़ी सारांश बनाया जा रहा है…',
    'This sends your description to Google Gemini to create the English summary.': 'आपके विवरण का अंग्रेज़ी सारांश बनाने के लिए इसे Google Gemini को भेजा जाएगा।',
    'Reason for your hospital visit (English) *': 'अस्पताल आने का कारण (अंग्रेज़ी में) *',
    'Use the summary button above or enter a short reason here.': 'ऊपर दिए बटन से अंग्रेज़ी सारांश बनाएँ या यहाँ अंग्रेज़ी में छोटा कारण लिखें।',
    'Visit reason filled in. Review it before continuing.': 'अंग्रेज़ी कारण भर दिया गया है। आगे बढ़ने से पहले जाँचें।',
    'Optional follow-up questions': 'वैकल्पिक अनुवर्ती प्रश्न',
    'Duration *': 'अवधि *',
    'Select duration': 'अवधि चुनें',
    'Less than 1 day': '1 दिन से कम',
    '1 to 3 days': '1 से 3 दिन',
    '4 to 7 days': '4 से 7 दिन',
    '1 to 2 weeks': '1 से 2 सप्ताह',
    'More than 2 weeks': '2 सप्ताह से अधिक',
    'Severity *': 'तीव्रता *',
    'Select severity': 'तीव्रता चुनें',
    'Mild (manageable)': 'हल्की (सहने योग्य)',
    'Moderate (interferes with routine)': 'मध्यम (दिनचर्या प्रभावित)',
    'Severe (unbearable)': 'गंभीर (असहनीय)',
    'Existing Chronic Conditions': 'पहले से मौजूद दीर्घकालिक बीमारियाँ',
    'e.g. Hypertension, diabetes': 'उदाहरण: उच्च रक्तचाप, मधुमेह',
    'Current Medications': 'वर्तमान दवाइयाँ',
    'e.g. Telma 40, Metformin 500': 'उदाहरण: टेल्मा 40, मेटफॉर्मिन 500',
    'Known Drug Allergies': 'दवाइयों से ज्ञात एलर्जी',
    'e.g. No known drug allergies, or Penicillin': 'उदाहरण: कोई ज्ञात एलर्जी नहीं, या पेनिसिलिन',
    'Save & Proceed to Report Upload': 'सहेजें और रिपोर्ट अपलोड करें',
    'Saving...': 'सहेजा जा रहा है…',
    'Step 3: Medical Report & Physical Paper Scan': 'चरण 3: मेडिकल रिपोर्ट और कागज़ी रिपोर्ट स्कैन',
    'Take Photo of Report': 'रिपोर्ट की तस्वीर लें',
    'Upload Existing File': 'मौजूदा फ़ाइल अपलोड करें',
    'Photograph paper prescriptions, lab printouts, or upload existing electronic documents.': 'कागज़ी पर्चे या लैब रिपोर्ट की तस्वीर लें, या मौजूदा डिजिटल दस्तावेज़ अपलोड करें।',
    'Align paper report page within frame': 'रिपोर्ट के पृष्ठ को फ्रेम के अंदर रखें',
    'Hold still for best sharpness': 'साफ़ तस्वीर के लिए कैमरा स्थिर रखें',
    'Cancel': 'रद्द करें',
    'Capture Page': 'पृष्ठ की तस्वीर लें',
    'Preview: Page': 'पूर्वावलोकन: पृष्ठ',
    'Check if the text, tests, and numerical values are clearly legible before uploading.': 'अपलोड करने से पहले जाँचें कि पाठ, जाँच और संख्याएँ साफ़ दिखाई दे रही हैं।',
    'Retake Photo': 'फिर से तस्वीर लें',
    'Uploading & Processing...': 'अपलोड और प्रक्रिया हो रही है…',
    'Upload Page': 'पृष्ठ अपलोड करें',
    'Photograph Paper Report Page': 'कागज़ी रिपोर्ट के पृष्ठ की तस्वीर लें',
    'Position your phone camera over the paper lab report or prescription to extract lab findings.': 'जाँच के परिणाम पढ़ने के लिए फ़ोन कैमरे को कागज़ी लैब रिपोर्ट या पर्चे के ऊपर रखें।',
    'Launch Camera Viewfinder': 'कैमरा खोलें',
    'Use Device Camera App': 'डिवाइस का कैमरा उपयोग करें',
    'Select Medical Report Document': 'मेडिकल रिपोर्ट चुनें',
    'PDF, JPG, JPEG, PNG (Single or Multi-page documents up to 15MB)': 'PDF, JPG, JPEG, PNG (एक या कई पृष्ठों के दस्तावेज़, अधिकतम 15MB)',
    'Browse Device Files': 'डिवाइस की फ़ाइलें चुनें',
    'Document Pages Attached': 'दस्तावेज़ के पृष्ठ जोड़े गए',
    'lab results extracted': 'लैब परिणाम निकाले गए',
    'Photograph Page': 'पृष्ठ की तस्वीर लें',
    'Visit reason translation is unavailable. Please try again or enter the reason in English.': 'आने के कारण का अनुवाद उपलब्ध नहीं है। फिर से प्रयास करें या कारण अंग्रेज़ी में लिखें।',
    'Could not summarize the description.': 'विवरण का सारांश नहीं बन सका।',
    'Finish Check-in': 'चेक-इन पूरा करें',
    'Check-in submitted': 'चेक-इन जमा हो गया',
    'Your intake and attached reports are ready for the care team. Please wait in the OPD lounge until your token is called.': 'आपकी जानकारी और रिपोर्ट देखभाल टीम के लिए तैयार हैं। टोकन बुलाए जाने तक ओपीडी प्रतीक्षालय में रहें।',
    'Start another check-in': 'एक और चेक-इन शुरू करें',
  },
  kn: {
    'Patient OPD Check-In': 'ರೋಗಿ OPD ಚೆಕ್-ಇನ್',
    'Smart Clinical Chatbot & Report Analysis': 'ಸ್ಮಾರ್ಟ್ ಕ್ಲಿನಿಕಲ್ ಚಾಟ್‌ಬಾಟ್ ಮತ್ತು ವರದಿ ವಿಶ್ಲೇಷಣೆ',
    '🌐 Language:': '🌐 ಭಾಷೆ:',
    '1. Register / Check-in': '1. ನೋಂದಣಿ / ಚೆಕ್-ಇನ್',
    '2. Intake Questions': '2. ಆರೋಗ್ಯ ಪ್ರಶ್ನೆಗಳು',
    '3. Reports & Summary': '3. ವರದಿಗಳು ಮತ್ತು ಸಾರಾಂಶ',
    'Registration Successful!': 'ನೋಂದಣಿ ಯಶಸ್ವಿಯಾಗಿದೆ!',
    'Your Permanent Patient ID (MRN) has been assigned:': 'ನಿಮ್ಮ ಶಾಶ್ವತ ರೋಗಿ ID (MRN) ನೀಡಲಾಗಿದೆ:',
    'Copy Patient ID': 'ರೋಗಿ ID ನಕಲಿಸಿ',
    'Copied!': 'ನಕಲಿಸಲಾಗಿದೆ!',
    'Please save this ID!': 'ದಯವಿಟ್ಟು ಈ ID ಅನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಇಡಿ!',
    'Continue to Clinical Intake Questions': 'ಆರೋಗ್ಯ ಪ್ರಶ್ನೆಗಳಿಗೆ ಮುಂದುವರಿಯಿರಿ',
    'A. New Patient Registration': 'A. ಹೊಸ ರೋಗಿ ನೋಂದಣಿ',
    'B. Returning Patient Check-in': 'B. ಹಿಂದಿರುಗುವ ರೋಗಿ ಚೆಕ್-ಇನ್',
    'New Patient Registration': 'ಹೊಸ ರೋಗಿ ನೋಂದಣಿ',
    'Returning Patient Quick Check-in': 'ಹಿಂದಿರುಗುವ ರೋಗಿಯ ತ್ವರಿತ ಚೆಕ್-ಇನ್',
    'Mobile Phone Number (10 digits) *': 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (10 ಅಂಕಿಗಳು) *',
    'Full Name *': 'ಪೂರ್ಣ ಹೆಸರು *',
    'Age *': 'ವಯಸ್ಸು *',
    'Gender *': 'ಲಿಂಗ *',
    'Select gender': 'ಲಿಂಗ ಆಯ್ಕೆಮಾಡಿ',
    'Male': 'ಪುರುಷ',
    'Female': 'ಮಹಿಳೆ',
    'Other': 'ಇತರೆ',
    'Registering...': 'ನೋಂದಣಿಯಾಗುತ್ತಿದೆ…',
    'Generate Patient ID & Issue OPD Token': 'ರೋಗಿ ID ರಚಿಸಿ ಮತ್ತು OPD ಟೋಕನ್ ನೀಡಿ',
    'Permanent Patient ID (MRN) *': 'ಶಾಶ್ವತ ರೋಗಿ ID (MRN) *',
    'Registered Mobile Number (Identity Verification) *': 'ನೋಂದಾಯಿತ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (ಗುರುತು ಪರಿಶೀಲನೆ) *',
    'Verifying Identity...': 'ಗುರುತು ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…',
    'Verify & Continue to Intake Questions': 'ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಆರೋಗ್ಯ ಪ್ರಶ್ನೆಗಳಿಗೆ ಮುಂದುವರಿಯಿರಿ',
    'Step 2: Clinical Intake Questionnaire': 'ಹಂತ 2: ಆರೋಗ್ಯ ಪ್ರಶ್ನಾವಳಿ',
    'Standard Intake Form': 'ಸಾಮಾನ್ಯ ಮಾಹಿತಿ ಫಾರ್ಮ್',
    'Switch to Chatbot': 'ಚಾಟ್‌ಬಾಟ್‌ಗೆ ಬದಲಿಸಿ',
    'Describe why you came to the hospital': 'ನೀವು ಆಸ್ಪತ್ರೆಗೆ ಬಂದ ಕಾರಣವನ್ನು ವಿವರಿಸಿ',
    'Type or speak in your preferred language.': 'ನಿಮ್ಮ ಆಯ್ಕೆಯ ಭಾಷೆಯಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಮಾತನಾಡಿ.',
    'Microphone language': 'ಮೈಕ್ರೊಫೋನ್ ಭಾಷೆ',
    'Your browser may use an online speech service. Review the text before continuing.': 'ನಿಮ್ಮ ಬ್ರೌಸರ್ ಆನ್‌ಲೈನ್ ಧ್ವನಿ ಸೇವೆಯನ್ನು ಬಳಸಬಹುದು. ಮುಂದುವರಿಯುವ ಮೊದಲು ಪಠ್ಯ ಪರಿಶೀಲಿಸಿ.',
    'Fill in English visit reason': 'ಭೇಟಿಯ ಕಾರಣವನ್ನು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಬರೆಯಿರಿ',
    'Creating summary…': 'ಇಂಗ್ಲಿಷ್ ಸಾರಾಂಶ ರಚಿಸಲಾಗುತ್ತಿದೆ…',
    'This sends your description to Google Gemini to create the English summary.': 'ಇಂಗ್ಲಿಷ್ ಸಾರಾಂಶಕ್ಕಾಗಿ ನಿಮ್ಮ ವಿವರಣೆಯನ್ನು Google Gemini ಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ.',
    'Reason for your hospital visit (English) *': 'ಆಸ್ಪತ್ರೆಗೆ ಬಂದ ಕಾರಣ (ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ) *',
    'Use the summary button above or enter a short reason here.': 'ಮೇಲಿನ ಬಟನ್ ಬಳಸಿ ಅಥವಾ ಇಲ್ಲಿ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಚಿಕ್ಕ ಕಾರಣ ಬರೆಯಿರಿ.',
    'Visit reason filled in. Review it before continuing.': 'ಭೇಟಿಯ ಕಾರಣವನ್ನು ತುಂಬಲಾಗಿದೆ. ಮುಂದುವರಿಯುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ.',
    'Optional follow-up questions': 'ಐಚ್ಛಿಕ ಅನುಸರಣಾ ಪ್ರಶ್ನೆಗಳು',
    'Duration *': 'ಅವಧಿ *',
    'Select duration': 'ಅವಧಿ ಆಯ್ಕೆಮಾಡಿ',
    '1 to 3 days': '1 ರಿಂದ 3 ದಿನಗಳು',
    '4 to 7 days': '4 ರಿಂದ 7 ದಿನಗಳು',
    '1 to 2 weeks': '1 ರಿಂದ 2 ವಾರಗಳು',
    'More than 2 weeks': '2 ವಾರಗಳಿಗಿಂತ ಹೆಚ್ಚು',
    'Severity *': 'ತೀವ್ರತೆ *',
    'Select severity': 'ತೀವ್ರತೆ ಆಯ್ಕೆಮಾಡಿ',
    'Mild (manageable)': 'ಸೌಮ್ಯ (ನಿಭಾಯಿಸಬಹುದಾದ)',
    'Moderate (interferes with routine)': 'ಮಧ್ಯಮ (ದಿನಚರ್ಯೆಗೆ ಅಡ್ಡಿ)',
    'Severe (unbearable)': 'ತೀವ್ರ (ಸಹಿಸಲಾಗದು)',
    'Existing Chronic Conditions': 'ಈಗಾಗಲೇ ಇರುವ ದೀರ್ಘಕಾಲದ ಕಾಯಿಲೆಗಳು',
    'e.g. Hypertension, diabetes': 'ಉದಾ: ಅಧಿಕ ರಕ್ತದೊತ್ತಡ, ಮಧುಮೇಹ',
    'Current Medications': 'ಪ್ರಸ್ತುತ ಔಷಧಿಗಳು',
    'e.g. Telma 40, Metformin 500': 'ಉದಾ: ಟೆಲ್ಮಾ 40, ಮೆಟ್‌ಫಾರ್ಮಿನ್ 500',
    'Known Drug Allergies': 'ತಿಳಿದಿರುವ ಔಷಧಿ ಅಲರ್ಜಿಗಳು',
    'e.g. No known drug allergies, or Penicillin': 'ಉದಾ: ತಿಳಿದಿರುವ ಅಲರ್ಜಿ ಇಲ್ಲ, ಅಥವಾ ಪೆನಿಸಿಲಿನ್',
    'Less than 1 day': '1 ದಿನಕ್ಕಿಂತ ಕಡಿಮೆ',
    'Save & Proceed to Report Upload': 'ಉಳಿಸಿ ಮತ್ತು ವರದಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
    'Saving...': 'ಉಳಿಸಲಾಗುತ್ತಿದೆ…',
    'Step 3: Medical Report & Physical Paper Scan': 'ಹಂತ 3: ವೈದ್ಯಕೀಯ ವರದಿ ಮತ್ತು ಕಾಗದದ ವರದಿ ಸ್ಕ್ಯಾನ್',
    'Take Photo of Report': 'ವರದಿಯ ಫೋಟೋ ತೆಗೆಯಿರಿ',
    'Upload Existing File': 'ಇರುವ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
    'Photograph paper prescriptions, lab printouts, or upload existing electronic documents.': 'ಕಾಗದದ ಪ್ರಿಸ್ಕ್ರಿಪ್ಶನ್ ಅಥವಾ ಲ್ಯಾಬ್ ವರದಿಯ ಫೋಟೋ ತೆಗೆದುಕೊಳ್ಳಿ, ಅಥವಾ ಡಿಜಿಟಲ್ ದಾಖಲೆ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
    'Align paper report page within frame': 'ವರದಿ ಪುಟವನ್ನು ಚೌಕಟ್ಟಿನೊಳಗೆ ಇರಿಸಿ',
    'Hold still for best sharpness': 'ಸ್ಪಷ್ಟ ಚಿತ್ರಕ್ಕಾಗಿ ಕ್ಯಾಮೆರಾವನ್ನು ಸ್ಥಿರವಾಗಿ ಹಿಡಿಯಿರಿ',
    'Cancel': 'ರದ್ದುಮಾಡಿ',
    'Capture Page': 'ಪುಟದ ಚಿತ್ರ ತೆಗೆಯಿರಿ',
    'Preview: Page': 'ಮುನ್ನೋಟ: ಪುಟ',
    'Check if the text, tests, and numerical values are clearly legible before uploading.': 'ಅಪ್‌ಲೋಡ್ ಮಾಡುವ ಮೊದಲು ಪಠ್ಯ, ಪರೀಕ್ಷೆಗಳು ಮತ್ತು ಸಂಖ್ಯೆಗಳು ಸ್ಪಷ್ಟವಾಗಿವೆಯೇ ಪರಿಶೀಲಿಸಿ.',
    'Retake Photo': 'ಮತ್ತೆ ಫೋಟೋ ತೆಗೆಯಿರಿ',
    'Uploading & Processing...': 'ಅಪ್‌ಲೋಡ್ ಮತ್ತು ಪ್ರಕ್ರಿಯೆ ನಡೆಯುತ್ತಿದೆ…',
    'Upload Page': 'ಪುಟವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
    'Photograph Paper Report Page': 'ಕಾಗದದ ವರದಿ ಪುಟದ ಫೋಟೋ ತೆಗೆಯಿರಿ',
    'Position your phone camera over the paper lab report or prescription to extract lab findings.': 'ಲ್ಯಾಬ್ ಫಲಿತಾಂಶಗಳನ್ನು ಓದಲು ಫೋನ್ ಕ್ಯಾಮೆರಾವನ್ನು ಕಾಗದದ ವರದಿ ಅಥವಾ ಪ್ರಿಸ್ಕ್ರಿಪ್ಶನ್ ಮೇಲೆ ಇರಿಸಿ.',
    'Launch Camera Viewfinder': 'ಕ್ಯಾಮೆರಾ ತೆರೆಯಿರಿ',
    'Use Device Camera App': 'ಸಾಧನದ ಕ್ಯಾಮೆರಾ ಬಳಸಿ',
    'Select Medical Report Document': 'ವೈದ್ಯಕೀಯ ವರದಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ',
    'PDF, JPG, JPEG, PNG (Single or Multi-page documents up to 15MB)': 'PDF, JPG, JPEG, PNG (ಒಂದು ಅಥವಾ ಹಲವು ಪುಟಗಳ ದಾಖಲೆ, ಗರಿಷ್ಠ 15MB)',
    'Browse Device Files': 'ಸಾಧನದ ಫೈಲ್‌ಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ',
    'Document Pages Attached': 'ದಾಖಲೆಯ ಪುಟಗಳನ್ನು ಸೇರಿಸಲಾಗಿದೆ',
    'lab results extracted': 'ಲ್ಯಾಬ್ ಫಲಿತಾಂಶಗಳನ್ನು ಹೊರತೆಗೆದಿದೆ',
    'Photograph Page': 'ಪುಟದ ಫೋಟೋ ತೆಗೆಯಿರಿ',
    'Visit reason translation is unavailable. Please try again or enter the reason in English.': 'ಭೇಟಿಯ ಕಾರಣದ ಅನುವಾದ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಕಾರಣವನ್ನು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ನಮೂದಿಸಿ.',
    'Could not summarize the description.': 'ವಿವರಣೆಯ ಸಾರಾಂಶ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
    'Finish Check-in': 'ಚೆಕ್-ಇನ್ ಪೂರ್ಣಗೊಳಿಸಿ',
    'Check-in submitted': 'ಚೆಕ್-ಇನ್ ಸಲ್ಲಿಸಲಾಗಿದೆ',
    'Your intake and attached reports are ready for the care team. Please wait in the OPD lounge until your token is called.': 'ನಿಮ್ಮ ಮಾಹಿತಿ ಮತ್ತು ವರದಿಗಳು ಆರೈಕೆ ತಂಡಕ್ಕೆ ಸಿದ್ಧವಾಗಿವೆ. ನಿಮ್ಮ ಟೋಕನ್ ಕರೆಯುವವರೆಗೆ OPD ಕಾಯುವ ಸ್ಥಳದಲ್ಲಿ ನಿರೀಕ್ಷಿಸಿ.',
    'Start another check-in': 'ಮತ್ತೊಂದು ಚೆಕ್-ಇನ್ ಪ್ರಾರಂಭಿಸಿ',
  },
};

const loadPatientFlow = () => {
  try { return JSON.parse(sessionStorage.getItem(FLOW_KEY) || 'null'); } catch { return null; }
};

function describeExtraction(extraction) {
  const labs = extraction?.extracted_rows?.length || 0;
  const medications = extraction?.extracted_medications || [];
  const readable = medications.filter(item => item.medicine_name && !item.medicine_name.startsWith('Unclear')).length;
  const parts = [];
  if (readable) parts.push(`${readable} medication ${readable === 1 ? 'entry' : 'entries'} for doctor review`);
  const unclear = medications.length - readable;
  if (unclear) parts.push(`${unclear} unclear medication ${unclear === 1 ? 'entry' : 'entries'} for doctor review`);
  if (labs) parts.push(`${labs} lab ${labs === 1 ? 'result' : 'results'} extracted`);
  if (parts.length) return parts.join(' ? ');
  if (extraction?.status === 'error') return 'OCR could not read this file';
  return 'No medication or lab results could be read';
}


export default function PatientIntake({ activeStep = 1, onStepChange = () => {} }) {
  const [allowGeminiOcr, setAllowGeminiOcr] = useState(false);
  const [savedFlow] = useState(loadPatientFlow);
  const step = activeStep;
  const setStep = onStepChange;
  const [patient, setPatient] = useState(savedFlow?.patient || null);
  const [visit, setVisit] = useState(savedFlow?.visit || null);
  const [patientToken, setPatientToken] = useState(savedFlow?.patientToken || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [generatedSummary, setGeneratedSummary] = useState(null);
  const [pastVisits, setPastVisits] = useState(savedFlow?.pastVisits || []);
  const [isReturningPatient, setIsReturningPatient] = useState(false);

  // Check-in Tab Mode: 'new' | 'returning'
  const [checkinMode, setCheckinMode] = useState('new');

  // New Patient Form States
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [newPatientRegistered, setNewPatientRegistered] = useState(false);
  const [copiedMRN, setCopiedMRN] = useState(false);

  // Returning Patient Form States
  const [returningMRN, setReturningMRN] = useState('');
  const [verificationPhone, setVerificationPhone] = useState('');
  const [returningError, setReturningError] = useState('');
  const [isVerifyingReturning, setIsVerifyingReturning] = useState(false);

  // Forgot MRN Lookup States
  const [showForgotMRN, setShowForgotMRN] = useState(false);
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupName, setLookupName] = useState('');
  const [lookupResults, setLookupResults] = useState([]);
  const [isLookingUp, setIsLookingUp] = useState(false);

  // Identity conflict state
  const [nameConflict, setNameConflict] = useState(null);

  // Step 2 Intake Form States
  const [reason, setReason] = useState('');
  const [dictationLanguage, setDictationLanguage] = useState('en-IN');
  const [summarizingReason, setSummarizingReason] = useState(false);
  const [recordingReason, setRecordingReason] = useState(false);
  const [reasonSummaryMessage, setReasonSummaryMessage] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [duration, setDuration] = useState('');
  const [severity, setSeverity] = useState('');
  const [associated, setAssociated] = useState('');
  const [conditions, setConditions] = useState('');
  const [medications, setMedications] = useState('');
  const [allergies, setAllergies] = useState('');
  const [intakeError, setIntakeError] = useState('');
  const [guidedAnswers, setGuidedAnswers] = useState([]);
  const [intakeMode, setIntakeMode] = useState('chat'); // 'chat' | 'form'
  const [chatCompleted, setChatCompleted] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState(() => {
    try {
      return localStorage.getItem('chakshu_patient_lang') || 'en';
    } catch {
      return 'en';
    }
  });
  const tr = (text) => PATIENT_UI_TRANSLATIONS[selectedLanguage]?.[text] || text;

  // Sync selectedLanguage -> dictationLanguage & localStorage
  useEffect(() => {
    try {
      localStorage.setItem('chakshu_patient_lang', selectedLanguage);
    } catch {}
    const map = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' };
    setDictationLanguage(map[selectedLanguage] || 'en-IN');
  }, [selectedLanguage]);

  // Step 3: Reports & Scan state
  const [activeUploadTab, setActiveUploadTab] = useState('camera'); // 'camera' | 'file'
  const [uploadStatus, setUploadStatus] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedPages, setUploadedPages] = useState([]);
  const [groupId] = useState(() => `GRP-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`);

  // In-browser camera states
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [capturedBlob, setCapturedBlob] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraAttempt = useRef(0);
  const photoUrls = useRef(new Set());

  useEffect(() => {
    if (activeStep > 1 && !visit) onStepChange(1);
  }, [activeStep, visit]);

  const persistEncounter = (nextPatient, nextVisit, token, nextPastVisits = []) => {
    sessionStorage.setItem(FLOW_KEY, JSON.stringify({ patient: nextPatient, visit: nextVisit, patientToken: token, pastVisits: nextPastVisits }));
    setPatientToken(token);
  };

  const stopCamera = () => {
    cameraAttempt.current += 1;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraReady(false);
    setCameraStarting(false);
    setIsCameraActive(false);
  };

  useEffect(() => {
    const urls = photoUrls.current;
    return () => {
      cameraAttempt.current += 1;
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      urls.forEach(url => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!isCameraActive) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    let cancelled = false;
    const showError = () => {
      if (cancelled) return;
      stopCamera();
      setCameraError('The camera did not produce a preview. Try again or choose a photo from your device.');
    };
    const timer = setTimeout(showError, 8000);
    const markReady = () => {
      if (!cancelled && video.videoWidth && video.videoHeight && video.readyState >= 2) {
        clearTimeout(timer);
        setCameraReady(true);
      }
    };
    video.addEventListener('playing', markReady);
    video.srcObject = stream;
    video.play().then(markReady, showError);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      video.removeEventListener('playing', markReady);
      video.srcObject = null;
    };
  }, [isCameraActive]);

  const stagePhoto = file => {
    const url = URL.createObjectURL(file);
    photoUrls.current.add(url);
    setCapturedBlob(file);
    setPreviewUrl(url);
  };

  const copyMRNToClipboard = (mrn) => {
    if (navigator?.clipboard?.writeText && mrn) {
      navigator.clipboard.writeText(mrn);
      setCopiedMRN(true);
      setTimeout(() => setCopiedMRN(false), 2200);
    }
  };

  const startCamera = async () => {
    stopCamera();
    const attempt = cameraAttempt.current;
    setCameraError(null);
    setCameraStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera access is unavailable on this page. Choose or take a photo using your device instead.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      if (attempt !== cameraAttempt.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      setIsCameraActive(true);
    } catch (error) {
      if (attempt !== cameraAttempt.current) return;
      setCameraError(error.name === 'NotAllowedError'
        ? 'Allow camera access in your browser, or choose a photo from your device.'
        : error.message || 'Could not open the camera.');
    } finally {
      if (attempt === cameraAttempt.current) setCameraStarting(false);
    }
  };

  const handleCaptureSnapshot = () => {
    const video = videoRef.current;
    if (!cameraReady || !video?.videoWidth || !video.videoHeight || video.readyState < 2) return;
    const attempt = cameraAttempt.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      stopCamera();
      setCameraError('Could not capture a photo. Try again or choose an image.');
      return;
    }
    context.drawImage(video, 0, 0);
    setCameraReady(false);
    canvas.toBlob(blob => {
      if (attempt !== cameraAttempt.current) return;
      stopCamera();
      if (blob) stagePhoto(blob);
      else setCameraError('Could not capture a photo. Try again or choose an image.');
    }, 'image/jpeg', 0.92);
  };

  const handleDiscardSnapshot = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      photoUrls.current.delete(previewUrl);
    }
    setCapturedBlob(null);
    setPreviewUrl(null);
    setUploadStatus('');
  };

  const handleMobileCaptureFile = file => {
    if (!file) return;
    stopCamera();
    handleDiscardSnapshot();
    stagePhoto(file);
  };

  // 5. Upload staged captured image page
  const handleUploadCapturedPage = async () => {
    if (!capturedBlob || !patient || !visit) return;
    setIsUploading(true);
    setUploadStatus('Saving photo...');
    const pageNumber = uploadedPages.length + 1;
    const filename = `paper_report_page_${pageNumber}.jpg`;

    const formData = new FormData();
    formData.append('file', capturedBlob, filename);
    formData.append('patient_id', patient.patient_id);
    formData.append('visit_id', visit.visit_id);
    formData.append('group_id', groupId);
    formData.append('background_ocr', '1');
    if (allowGeminiOcr) formData.append('gemini_ocr_allowed', '1');

    try {
      const res = await fetch('/api/reports/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}` },
        body: formData
      });
      const data = await res.json();
      if (res.ok) {
        const extractionLabel = data.status === 'queued' ? 'OCR queued'
          : data.status === 'already_saved' ? 'Already on file'
          : describeExtraction(data.extraction);
        setUploadStatus(`✅ Page ${pageNumber} uploaded. ${extractionLabel}.`);
        setUploadedPages((prev) => [
          ...prev,
          {
            report_id: data.report?.report_id,
            filename,
            pageNumber,
            extractionLabel,
            preview: previewUrl,
            status: data.extraction?.status || 'success'
          }
        ]);
        if (data.summary) {
          setGeneratedSummary(data.summary);
        }
        setCapturedBlob(null);
        setPreviewUrl(null);
      } else {
        setUploadStatus(`❌ Upload failed: ${data.error || 'Server error'}`);
      }
    } catch (err) {
      setUploadStatus(`❌ Upload failed: ${err.message}`);
    } finally {
      setIsUploading(false);
    }
  };

  // 6. Direct file upload handler (PDF / JPG / PNG)
  const handleDirectFileUpload = async (file) => {
    if (!file || !patient || !visit) return;
    setIsUploading(true);
    setUploadStatus(`Uploading ${file.name} ...`);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('patient_id', patient.patient_id);
    formData.append('visit_id', visit.visit_id);
    formData.append('group_id', groupId);
    formData.append('background_ocr', '1');
    if (allowGeminiOcr) formData.append('gemini_ocr_allowed', '1');

    try {
      const res = await fetch('/api/reports/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}` },
        body: formData
      });
      const data = await res.json();
      if (res.ok) {
        const extractionLabel = data.status === 'queued' ? 'OCR queued'
          : data.status === 'already_saved' ? 'Already on file'
          : describeExtraction(data.extraction);
        setUploadStatus(`✅ ${file.name} uploaded. ${extractionLabel}.`);
        setUploadedPages((prev) => [
          ...prev,
          {
            report_id: data.report?.report_id,
            filename: file.name,
            pageNumber: prev.length + 1,
            extractionLabel,
            status: data.extraction?.status || 'success'
          }
        ]);
        if (data.summary) {
          setGeneratedSummary(data.summary);
        }
      } else {
        setUploadStatus(`❌ Error: ${data.error}`);
      }
    } catch (err) {
      setUploadStatus(`❌ Upload failed: ${err.message}`);
    } finally {
      setIsUploading(false);
    }
  };

  // 7A. NEW PATIENT REGISTRATION
  const handleRegister = async (e, options = {}) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!phone.trim() || !name.trim()) return;
    setIsSubmitting(true);
    setNameConflict(null);

    try {
      const payload = {
        phone: phone.trim(),
        name: name.trim(),
        age: parseInt(age) || null,
        gender,
        force_new: options.force_new || false,
        confirm_existing: options.confirm_existing || false
      };

      const res = await fetch('/api/patients/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      // Handle phone/name conflict
      if (res.status === 409 && data.status === 'name_conflict') {
        setNameConflict(data);
        setIsSubmitting(false);
        return;
      }

      if (!res.ok) {
        alert(data.error || 'Check-in failed');
        setIsSubmitting(false);
        return;
      }

      setPatient(data.patient);
      setVisit(data.visit);
      persistEncounter(data.patient, data.visit, data.patient_token, data.past_visits || []);
      setIsReturningPatient(!data.is_new);

      if (data.past_visits && data.past_visits.length > 0) {
        setPastVisits(data.past_visits);
        const lastPv = data.past_visits[0];
        if (lastPv.intake?.medical_conditions) setConditions(lastPv.intake.medical_conditions);
        if (lastPv.intake?.current_medications) setMedications(lastPv.intake.current_medications);
        if (lastPv.intake?.known_allergies) setAllergies(lastPv.intake.known_allergies);
      }

      if (data.is_new) {
        // Prominently display newly assigned Short Permanent Patient ID (MRN)
        setNewPatientRegistered(true);
      } else {
        // Recognized returning patient by phone match -> proceed directly
        setStep(2);
      }
    } catch (err) {
      console.error('Registration failed', err);
      alert('Unable to connect to check-in server');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 7B. RETURNING PATIENT CHECK-IN WITH MRN & IDENTITY VERIFICATION
  const handleReturningCheckin = async (e) => {
    e.preventDefault();
    if (!returningMRN.trim()) return;
    setIsVerifyingReturning(true);
    setReturningError('');

    try {
      const res = await fetch('/api/patients/checkin-returning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patient_id: returningMRN.trim(),
          verification_phone: verificationPhone.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setReturningError(data.error || 'Identity verification failed.');
        setIsVerifyingReturning(false);
        return;
      }

      setPatient(data.patient);
      setVisit(data.visit);
      persistEncounter(data.patient, data.visit, data.patient_token, data.past_visits || []);
      setIsReturningPatient(true);
      if (data.past_visits) {
        setPastVisits(data.past_visits);
      }
      if (data.prefill) {
        if (data.prefill.medical_conditions) setConditions(data.prefill.medical_conditions);
        if (data.prefill.current_medications) setMedications(data.prefill.current_medications);
        if (data.prefill.known_allergies) setAllergies(data.prefill.known_allergies);
      }

      // Advance to questionnaire
      setStep(2);
    } catch (err) {
      console.error('Returning checkin error:', err);
      setReturningError('Network error connecting to hospital check-in server.');
    } finally {
      setIsVerifyingReturning(false);
    }
  };

  // 7C. LOOKUP MRN BY PHONE (IF FORGOTTEN)
  const handleLookupMRN = async (e) => {
    e.preventDefault();
    if (!lookupPhone.trim()) return;
    setIsLookingUp(true);
    try {
      const res = await fetch('/api/patients/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: lookupPhone.trim(),
          name: lookupName.trim()
        })
      });
      const data = await res.json();
      setLookupResults(data.patients || []);
    } catch (err) {
      console.error('Lookup failed', err);
    } finally {
      setIsLookingUp(false);
    }
  };

  // 8. Submit Intake Questionnaire
  async function summarizeReason(description) {
    if (!description || !visit?.visit_id || !patientToken) return;
    setSummarizingReason(true);
    setReasonSummaryMessage('');
    try {
      const response = await fetch('/api/intake/visit-reason', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patientToken}` },
        body: JSON.stringify({ visit_id: visit.visit_id, description, consent: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setReason(data.reason);
      if (!symptoms.trim()) setSymptoms(description);
      setReasonSummaryMessage('Visit reason filled in. Review it before continuing.');
    } catch (error) {
      setReasonSummaryMessage(selectedLanguage === 'en'
        ? (error.message || 'Could not summarize the description.')
        : 'Visit reason translation is unavailable. Please try again or enter the reason in English.');
    } finally {
      setSummarizingReason(false);
    }
  }

  const handleSaveIntake = async (e) => {
    e.preventDefault();
    if (summarizingReason || recordingReason) return;
    if (isSubmitting) return;
    if (!reason.trim()) {
      setIntakeError('Enter the main reason for your visit.');
      return;
    }
    setIntakeError('');
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patientToken}` },
        body: JSON.stringify({
          visit_id: visit.visit_id,
          patient_id: patient.patient_id,
          reason_for_visit: reason,
          symptoms_text: [
            symptoms,
            ...guidedAnswers.filter(({ answer }) => answer).map(
              ({ question, answer }) => `${question}\n${answer}`
            ),
          ].filter(Boolean).join('\n\n'),
          duration,
          severity,
          associated_symptoms: associated,
          medical_conditions: conditions,
          current_medications: medications,
          known_allergies: allergies
        })
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) {
        setIntakeError('This check-in session is no longer valid. Start a new check-in before submitting.');
        return;
      }
      if (!res.ok || !data?.summary) {
        setIntakeError('We could not confirm the save. Your answers are still here. Try saving again.');
        return;
      }
      setGeneratedSummary(data.summary);
      setStep(3);
    } catch {
      setIntakeError('We could not reach the server to confirm the save. Your answers are still here. Try saving again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="patient-intake-flow" style={{ maxWidth: '840px', margin: '0 auto' }}>
      {/* Top Patient Dashboard Header with Top-Right Language Switcher */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        background: '#ffffff',
        border: '1.5px solid #e2e8f0',
        borderRadius: '16px',
        padding: '12px 20px',
        marginBottom: '20px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '38px', height: '38px', borderRadius: '10px',
            background: '#eff6ff', display: 'flex', alignItems: 'center',
            justifyContent: 'center', color: '#2563eb'
          }}>
            <MessageCircle size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0f172a' }}>
              {selectedLanguage === 'hi' ? 'मरीज सेवा एवं चेक-इन' :
               selectedLanguage === 'kn' ? 'ರೋಗಿ ಸೇವೆ ಮತ್ತು ಚೆಕ್-ಇನ್' :
               tr('Patient OPD Check-In')}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              {selectedLanguage === 'hi' ? 'स्मार्ट क्लिनिकल चैटबॉट और रिपोर्ट विश्लेषण' :
               selectedLanguage === 'kn' ? 'ಸ್ಮಾರ್ಟ್ ಕ್ಲಿನಿಕಲ್ ಚಾಟ್‌ಬಾಟ್ ಮತ್ತು ವರದಿ ವಿಶ್ಲೇಷಣೆ' :
               tr('Smart Clinical Chatbot & Report Analysis')}
            </div>
          </div>
        </div>

        {/* Top-Right Language Selector (English / Hindi / Kannada) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155' }}>
            {tr('🌐 Language:')}
          </span>
          <select
            id="top-patient-language-selector"
            value={selectedLanguage}
            onChange={(e) => setSelectedLanguage(e.target.value)}
            title="Choose language for patient dashboard and chatbot"
            style={{
              padding: '6px 14px',
              borderRadius: '10px',
              border: '1.5px solid #2563eb',
              background: '#eff6ff',
              color: '#1d4ed8',
              fontWeight: 700,
              fontSize: '0.88rem',
              cursor: 'pointer',
              outline: 'none',
              boxShadow: '0 1px 4px rgba(37,99,235,0.15)'
            }}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी (Hindi)</option>
            <option value="kn">ಕನ್ನಡ (Kannada)</option>
          </select>
        </div>
      </div>

      {/* Step Pills */}
      <div className="patient-step-pills" style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginBottom: '24px' }}>
        {[
          { num: 1, label: tr('1. Register / Check-in') },
          { num: 2, label: tr('2. Intake Questions') },
          { num: 3, label: tr('3. Reports & Summary') },
        ].map((s) => (
          <div
            key={s.num}
            style={{
              padding: '8px 16px',
              borderRadius: '9999px',
              fontSize: '0.82rem',
              fontWeight: 700,
              background: step === s.num ? '#2563eb' : (step > s.num ? '#dcfce7' : '#ffffff'),
              color: step === s.num ? '#ffffff' : (step > s.num ? '#15803d' : '#64748b'),
              border: '1px solid #e2e8f0',
              boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
            }}
          >
            {s.label}
          </div>
        ))}
      </div>

      {/* STEP 1: CHECK-IN OPTIONS */}
      {step === 1 && (
        <div>
          {/* PROMINENT PERMANENT PATIENT ID ANNOUNCEMENT (When genuinely new registration occurs) */}
          {newPatientRegistered ? (
            <div className="card" style={{ textAlign: 'center', padding: '36px 24px', background: '#eff6ff', border: '2px solid #bfdbfe' }}>
              <div className="checkin-mode-tabs" style={{
                width: '56px',
                height: '56px',
                background: '#2563eb',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
                margin: '0 auto 16px',
                boxShadow: '0 6px 16px rgba(37,99,235,0.3)'
              }}>
                <CheckCircle2 size={32} />
              </div>

              <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
                {tr('Registration Successful!')}
              </h2>
              <p style={{ color: '#475569', fontSize: '0.92rem', marginBottom: '18px' }}>
                {tr('Your Permanent Patient ID (MRN) has been assigned:')}
              </p>

              {/* Large MRN Display with Copy Action */}
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '12px',
                background: '#ffffff',
                border: '2px solid #2563eb',
                padding: '12px 24px',
                borderRadius: '16px',
                boxShadow: '0 4px 14px rgba(37,99,235,0.12)',
                marginBottom: '18px'
              }}>
                <span style={{ fontSize: '1.5rem', fontWeight: 800, color: '#1e3a8a', letterSpacing: '1px' }}>
                  {patient?.patient_id}
                </span>
                <button
                  type="button"
                  onClick={() => copyMRNToClipboard(patient?.patient_id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: copiedMRN ? '#ecfdf5' : '#f1f5f9',
                    border: '1px solid #cbd5e1',
                    padding: '6px 14px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    color: copiedMRN ? '#065f46' : '#1e293b'
                  }}
                >
                  {copiedMRN ? <Check size={16} /> : <Copy size={16} />}
                  <span>{tr(copiedMRN ? 'Copied!' : 'Copy Patient ID')}</span>
                </button>
              </div>

              <div style={{
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: '12px',
                padding: '12px 18px',
                maxWidth: '520px',
                margin: '0 auto 24px',
                fontSize: '0.86rem',
                color: '#92400e',
                textAlign: 'left'
              }}>
                📌 <strong>{tr('Please save this ID!')}</strong> {selectedLanguage === 'hi' ? 'भविष्य में चेक-इन और मेडिकल रिकॉर्ड देखने के लिए इस आईडी का उपयोग करें।' : selectedLanguage === 'kn' ? 'ಮುಂದಿನ ಚೆಕ್-ಇನ್ ಮತ್ತು ವೈದ್ಯಕೀಯ ದಾಖಲೆಗಳಿಗೆ ಈ ID ಬಳಸಿ.' : 'You will use this ID for future check-ins and to access your medical records without registering again.'} <strong>{patient?.patient_id}</strong>
              </div>

              <button
                type="button"
                className="btn-primary"
                style={{ padding: '12px 32px', fontSize: '0.98rem' }}
                onClick={() => {
                  setNewPatientRegistered(false);
                  setStep(2);
                }}
              >
                <span>{tr('Continue to Clinical Intake Questions')}</span>
                <ArrowRight size={18} />
              </button>
            </div>
          ) : (
            <div className="card">
              {/* TWO CLEAR CHECK-IN OPTIONS: A. NEW PATIENT vs B. RETURNING PATIENT */}
              <div style={{
                display: 'flex',
                background: '#f1f5f9',
                borderRadius: '12px',
                padding: '4px',
                marginBottom: '20px',
                gap: '4px'
              }}>
                <button
                  type="button"
                  onClick={() => setCheckinMode('new')}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    padding: '10px 16px',
                    borderRadius: '10px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    border: 'none',
                    cursor: 'pointer',
                    background: checkinMode === 'new' ? '#ffffff' : 'transparent',
                    color: checkinMode === 'new' ? '#2563eb' : '#64748b',
                    boxShadow: checkinMode === 'new' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <UserPlus size={18} />
                  <span>{tr('A. New Patient Registration')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCheckinMode('returning')}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    padding: '10px 16px',
                    borderRadius: '10px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    border: 'none',
                    cursor: 'pointer',
                    background: checkinMode === 'returning' ? '#ffffff' : 'transparent',
                    color: checkinMode === 'returning' ? '#2563eb' : '#64748b',
                    boxShadow: checkinMode === 'returning' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <History size={18} />
                  <span>{tr('B. Returning Patient Check-in')}</span>
                </button>
              </div>

              {/* IDENTITY CONFLICT RESOLUTION MODAL / BANNER (Shared) */}
              {nameConflict && (
                <div style={{
                  background: '#fffbeb',
                  border: '1.5px solid #fde68a',
                  borderRadius: '16px',
                  padding: '18px 20px',
                  marginBottom: '20px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                    <AlertCircle size={24} style={{ color: '#d97706', flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, color: '#92400e', fontSize: '0.98rem' }}>
                        Identity Verification Needed
                      </div>
                      <div style={{ fontSize: '0.88rem', color: '#78350f', marginTop: '4px', lineHeight: 1.45 }}>
                        Mobile number <strong>{phone}</strong> is already registered under existing patient record:
                        <div style={{
                          background: '#ffffff',
                          border: '1px solid #fef3c7',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          marginTop: '8px',
                          fontWeight: 700,
                          color: '#0f172a'
                        }}>
                          👤 {nameConflict.existing_patient?.name} · MRN: {nameConflict.existing_patient?.patient_id}
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '14px' }}>
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ fontSize: '0.84rem', padding: '8px 14px' }}
                          onClick={(e) => {
                            setName(nameConflict.existing_patient?.name || name);
                            handleRegister(e, { confirm_existing: true });
                          }}
                          disabled={isSubmitting}
                        >
                          <CheckCircle2 size={15} />
                          <span>Yes, I am {nameConflict.existing_patient?.name}</span>
                        </button>

                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ fontSize: '0.84rem', padding: '8px 14px' }}
                          onClick={(e) => handleRegister(e, { force_new: true })}
                          disabled={isSubmitting}
                        >
                          <span>Register as new patient / family member</span>
                        </button>

                        <button
                          type="button"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#64748b',
                            fontSize: '0.84rem',
                            cursor: 'pointer',
                            padding: '8px 12px'
                          }}
                          onClick={() => setNameConflict(null)}
                        >
                          Edit details
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ---------------- MODE A: NEW PATIENT REGISTRATION ---------------- */}
              {checkinMode === 'new' && (
                <div>
                  <div className="card-title">
                    <UserPlus size={20} style={{ color: '#2563eb' }} />
                    <span>{tr('New Patient Registration')}</span>
                  </div>
                  <div className="card-subtitle">
                    First time visiting our hospital? Register your details to receive your permanent Patient ID (MRN) and OPD token.
                  </div>

                  <form onSubmit={(e) => handleRegister(e)}>
                    <div className="form-group">
                      <label className="form-label">{tr('Mobile Phone Number (10 digits) *')}</label>
                      <input
                        type="tel"
                        className="form-input"
                        placeholder="e.g. 9876543210 or +91 98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">{tr('Full Name *')}</label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="Full name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </div>

                    <div className="responsive-two-column" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      <div className="form-group">
                        <label className="form-label">{tr('Age *')}</label>
                        <input
                          type="number"
                          className="form-input"
                          placeholder="Enter age"
                          min="0"
                          max="130"
                          value={age}
                          onChange={(e) => setAge(e.target.value)}
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label className="form-label">{tr('Gender *')}</label>
                        <select className="form-select" value={gender} onChange={(e) => setGender(e.target.value)} required>
                          <option value="" disabled>{tr('Select gender')}</option>
                          <option value="Male">{tr('Male')}</option>
                          <option value="Female">{tr('Female')}</option>
                          <option value="Other">{tr('Other')}</option>
                        </select>
                      </div>
                    </div>

                    <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '12px' }} disabled={isSubmitting}>
                      <span>{isSubmitting ? tr('Registering...') : tr('Generate Patient ID & Issue OPD Token')}</span>
                      <ArrowRight size={16} />
                    </button>
                  </form>
                </div>
              )}

              {/* ---------------- MODE B: RETURNING PATIENT CHECK-IN ---------------- */}
              {checkinMode === 'returning' && (
                <div>
                  <div className="card-title">
                    <History size={20} style={{ color: '#2563eb' }} />
                    <span>{tr('Returning Patient Quick Check-in')}</span>
                  </div>
                  <div className="card-subtitle">
                    Enter your Permanent Patient ID (MRN) and verify your registered mobile number to check in for today's visit.
                  </div>

                  {returningError && (
                    <div style={{
                      padding: '12px 16px',
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      borderRadius: '12px',
                      color: '#991b1b',
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      marginBottom: '16px'
                    }}>
                      ⚠️ {returningError}
                    </div>
                  )}

                  <form onSubmit={handleReturningCheckin}>
                    <div className="form-group">
                      <label className="form-label">{tr('Permanent Patient ID (MRN) *')}</label>
                      <div style={{ position: 'relative' }}>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="e.g. P10482, P10001, or legacy PAT-..."
                          value={returningMRN}
                          onChange={(e) => setReturningMRN(e.target.value)}
                          required
                          style={{ textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.5px' }}
                        />
                      </div>
                    </div>

                    <div className="form-group">
                      <label className="form-label">{tr('Registered Mobile Number (Identity Verification) *')}</label>
                      <input
                        type="tel"
                        className="form-input"
                        placeholder="e.g. 9876543210 (10 digits)"
                        value={verificationPhone}
                        onChange={(e) => setVerificationPhone(e.target.value)}
                        required
                      />
                      <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
                        🔒 Required to verify your identity and protect confidential medical history before check-in.
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ width: '100%', marginTop: '12px' }}
                      disabled={isVerifyingReturning}
                    >
                      <KeyRound size={16} />
                      <span>{isVerifyingReturning ? tr('Verifying Identity...') : tr('Verify & Continue to Intake Questions')}</span>
                    </button>
                  </form>

                  {/* FORGOT MRN LOOKUP HELPER */}
                  <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #f1f5f9', textAlign: 'center' }}>
                    <button
                      type="button"
                      onClick={() => setShowForgotMRN(!showForgotMRN)}
                      style={{ background: 'transparent', border: 'none', color: '#2563eb', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}
                    >
                      {showForgotMRN ? 'Hide Patient ID Finder' : '🔍 Forgot your Patient ID? Find by Registered Mobile Number'}
                    </button>

                    {showForgotMRN && (
                      <div style={{
                        marginTop: '14px',
                        padding: '16px',
                        background: '#f8fafc',
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        textAlign: 'left'
                      }}>
                        <div style={{ fontWeight: 700, fontSize: '0.86rem', color: '#0f172a', marginBottom: '8px' }}>
                          Find your Permanent Patient ID (MRN)
                        </div>

                        <form onSubmit={handleLookupMRN} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <input
                            type="tel"
                            className="form-input"
                            style={{ flex: 1, minWidth: '180px' }}
                            placeholder="Enter 10-digit phone"
                            value={lookupPhone}
                            onChange={(e) => setLookupPhone(e.target.value)}
                            required
                          />
                          <button
                            type="submit"
                            className="btn-secondary"
                            disabled={isLookingUp}
                            style={{ padding: '8px 16px', fontSize: '0.84rem' }}
                          >
                            <Search size={14} />
                            <span>{isLookingUp ? 'Searching...' : 'Find ID'}</span>
                          </button>
                        </form>

                        {lookupResults.length > 0 && (
                          <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Records found:</div>
                            {lookupResults.map((rec) => (
                              <div
                                key={rec.patient_id}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  padding: '8px 12px',
                                  background: '#ffffff',
                                  borderRadius: '8px',
                                  border: '1px solid #cbd5e1'
                                }}
                              >
                                <div>
                                  <strong style={{ color: '#0f172a' }}>{rec.name}</strong>
                                  <span style={{ fontSize: '0.82rem', color: '#2563eb', marginLeft: '8px', fontWeight: 700 }}>
                                    MRN: {rec.patient_id}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                                  onClick={() => {
                                    setReturningMRN(rec.patient_id);
                                    setVerificationPhone(lookupPhone);
                                    setShowForgotMRN(false);
                                  }}
                                >
                                  Use this ID
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 2: INTAKE QUESTIONS */}
      {step === 2 && (
        <div className="card">
          <div className="card-title" style={{ position: 'relative' }}>
            <ClipboardList size={20} style={{ color: '#2563eb' }} />
            <span>{tr('Step 2: Clinical Intake Questionnaire')}</span>
            {/* Language selector — top-right of card header */}
            <select
              value={selectedLanguage}
              onChange={e => setSelectedLanguage(e.target.value)}
              title="Select language for chatbot questions"
              style={{
                position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)',
                fontSize: '0.82rem', padding: '4px 8px', borderRadius: 8,
                border: '1.5px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8',
                cursor: 'pointer', fontWeight: 600
              }}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="kn">ಕನ್ನಡ</option>
            </select>
          </div>
          <div className="card-subtitle">
            Token Issued: <strong style={{ color: '#2563eb' }}>{visit?.token_number}</strong> · Patient: <strong>{patient?.name}</strong> (MRN: <strong style={{ color: '#2563eb' }}>{patient?.patient_id}</strong>)
          </div>

          {/* RETURNING PATIENT RECOGNITION BANNER */}
          {pastVisits.length > 0 && (
            <div style={{
              background: '#f0fdf4',
              border: '1.5px solid #86efac',
              borderRadius: '14px',
              padding: '14px 18px',
              marginBottom: '20px',
              color: '#166534',
              fontSize: '0.9rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.96rem', marginBottom: '4px' }}>
                <CheckCircle2 size={18} style={{ color: '#16a34a' }} />
                <span>{selectedLanguage === 'hi' ? `वापसी पर स्वागत है, ${patient?.name}! आपका पिछला मेडिकल रिकॉर्ड मिल गया है।` : selectedLanguage === 'kn' ? `ಮತ್ತೆ ಸ್ವಾಗತ, ${patient?.name}! ನಿಮ್ಮ ಹಿಂದಿನ ವೈದ್ಯಕೀಯ ದಾಖಲೆಗಳು ದೊರೆತಿವೆ.` : `Welcome back, ${patient?.name}! We found your previous medical records.`}</span>
              </div>
              <div>
                {selectedLanguage === 'hi'
                  ? <>{pastVisits.length} पिछली परामर्श मुलाक़ातें और डॉक्टर के नोट MRN <strong>{patient?.patient_id}</strong> में मिले। आपकी दर्ज पुरानी बीमारियाँ और नियमित दवाइयाँ नीचे भरी गई हैं। बदलाव हो तो कृपया अपडेट करें।</>
                  : selectedLanguage === 'kn'
                    ? <>{pastVisits.length} ಹಿಂದಿನ ಸಮಾಲೋಚನೆಗಳು ಮತ್ತು ವೈದ್ಯರ ಟಿಪ್ಪಣಿಗಳು MRN <strong>{patient?.patient_id}</strong> ನಲ್ಲಿ ದೊರೆತಿವೆ. ದಾಖಲಾದ ಕಾಯಿಲೆಗಳು ಮತ್ತು ಔಷಧಿಗಳನ್ನು ಕೆಳಗೆ ತುಂಬಲಾಗಿದೆ. ಬದಲಾವಣೆಗಳಿದ್ದರೆ ನವೀಕರಿಸಿ.</>
                    : <>We identified <strong>{pastVisits.length} prior consultation(s)</strong> and past doctor notes on file for MRN <strong>{patient?.patient_id}</strong>. Your known chronic conditions and routine medications have been pre-filled below. Please update if anything has changed.</>}
              </div>
            </div>
          )}

          {/* ── CHATBOT MODE (default) ── */}
          {intakeMode === 'chat' && !chatCompleted && (
            <ChatIntake
              key={visit?.visit_id}
              patientToken={patientToken}
              language={selectedLanguage}
              onComplete={(structuredIntake) => {
                if (structuredIntake) {
                  if (structuredIntake.chief_complaint) setReason(structuredIntake.chief_complaint);
                  if (structuredIntake.symptoms_description) setSymptoms(structuredIntake.symptoms_description);
                  if (structuredIntake.duration) setDuration(structuredIntake.duration);
                  if (structuredIntake.severity && structuredIntake.severity !== 'unspecified') setSeverity(structuredIntake.severity);
                  if (structuredIntake.associated_symptoms) setAssociated(structuredIntake.associated_symptoms);
                  if (structuredIntake.allergies) setAllergies(structuredIntake.allergies);
                }
                setChatCompleted(true);
              }}
              onFallback={() => setIntakeMode('form')}
            />
          )}

          {/* After chatbot completes — show success + navigation */}
          {intakeMode === 'chat' && chatCompleted && (
            <div>
              <div style={{
                background: '#f0fdf4', border: '1.5px solid #86efac',
                borderRadius: 14, padding: '14px 18px', color: '#166534',
                display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14
              }}>
                <CheckCircle2 size={18} color="#16a34a" />
                <span>
                  <strong>
                  {selectedLanguage === 'hi' ? 'आपकी जानकारी सहेज ली गई है।' : selectedLanguage === 'kn' ? 'ನಿಮ್ಮ ಮಾಹಿತಿ ಉಳಿಸಲಾಗಿದೆ.' : 'Your responses have been saved.'}
                  </strong>{' '}
                  {selectedLanguage === 'hi' ? 'रिपोर्ट अपलोड करने के लिए अगला बटन दबाएँ।' : selectedLanguage === 'kn' ? 'ವರದಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ಮುಂದೆ ಕ್ಲಿಕ್ ಮಾಡಿ.' : 'Click Next to upload your reports.'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
                <button type="button" className="btn-secondary" onClick={() => setIntakeMode('form')}>
                  {selectedLanguage === 'hi' ? 'उत्तर देखें / संपादित करें' :
                   selectedLanguage === 'kn' ? 'ಉತ್ತರ ನೋಡಿ / ಸಂಪಾದಿಸಿ' :
                   'Review / Edit Answers'}
                </button>
                <button type="button" className="btn-primary" onClick={() => setStep(3)}>
                  {selectedLanguage === 'hi' ? 'अगला: रिपोर्ट अपलोड करें' :
                   selectedLanguage === 'kn' ? 'ಮುಂದೆ: ವರದಿ ಅಪ್‌ಲೋಡ್' :
                   'Next: Upload Reports'} <ArrowRight size={16} />
                </button>
              </div>
            </div>
          )}

          {/* ── FORM MODE — fallback or user switches ── */}
          {intakeMode === 'form' && (
            <form onSubmit={handleSaveIntake}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <span style={{ fontSize: '0.88rem', color: '#64748b' }}>{tr('Standard Intake Form')}</span>
                <button
                  type="button"
                  disabled={recordingReason || summarizingReason}
                  onClick={() => setIntakeMode('chat')}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    background: '#eff6ff', border: '1px solid #bfdbfe',
                    color: '#2563eb', borderRadius: 8, padding: '4px 10px',
                    fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer'
                  }}
                >
                  <MessageCircle size={14} />
                  <span>{tr('Switch to Chatbot')}</span>
                </button>
              </div>
            <div className="form-group">
              <label className="form-label" htmlFor="visit-description">{tr('Describe why you came to the hospital')}</label>
              <textarea
                id="visit-description"
                className="form-textarea"
                rows={3}
                placeholder={tr('Type or speak in your preferred language.')}
                value={symptoms}
                readOnly={summarizingReason}
                onChange={(e) => setSymptoms(e.target.value)}
              />
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                <label htmlFor="dictation-language">{tr('Microphone language')}</label>
                <select id="dictation-language" value={dictationLanguage}
                  onChange={(event) => setDictationLanguage(event.target.value)}>
                  <option value="en-IN" lang="en">English</option>
                  <option value="hi-IN" lang="hi">हिन्दी</option>
                  <option value="kn-IN" lang="kn">ಕನ್ನಡ</option>
                  <option value="ta-IN" lang="ta">தமிழ்</option>
                </select>
                <DictationButton
                  language={dictationLanguage}
                  continuous
                  startLabel="Speak to fill form"
                  stopLabel="Stop and summarize"
                  disabled={summarizingReason || !visit?.visit_id || !patientToken}
                  onListeningChange={setRecordingReason}
                  onTranscript={text => {
                    const description = [symptoms.trim(), text].filter(Boolean).join(' ');
                    setSymptoms(description);
                    summarizeReason(description);
                  }}
                />
              </div>
              <small>{tr('Your browser may use an online speech service. Review the text before continuing.')}</small>
              <div style={{ marginTop: 8 }}>
                <button type="button" className="btn-primary"
                  disabled={recordingReason || summarizingReason || !(symptoms.trim() || reason.trim()) || !visit?.visit_id || !patientToken}
                  onClick={() => summarizeReason((symptoms || reason).trim())}>
                  {summarizingReason ? tr('Creating summary…') : tr('Fill in English visit reason')}
                </button>
              </div>
              <small>{tr('This sends your description to Google Gemini to create the English summary.')}</small>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="visit-reason">{tr('Reason for your hospital visit (English) *')}</label>
              <input
                id="visit-reason"
                type="text"
                className="form-input"
                placeholder={tr('Use the summary button above or enter a short reason here.')}
                value={reason}
                readOnly={summarizingReason || recordingReason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={600}
                required
              />
              {reasonSummaryMessage && <p role="status">{tr(reasonSummaryMessage)}</p>}
            </div>

            <details className="form-group" open>
              <summary>
                {tr('Optional follow-up questions')}
              </summary>
              <GuidedIntake
                reason={reason || symptoms}
                visitId={visit?.visit_id}
                token={patientToken}
                language={selectedLanguage}
                entries={guidedAnswers}
                onAnswer={(entry) => setGuidedAnswers((previous) => [...previous, entry])}
              />
            </details>

            <div className="responsive-two-column" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{tr('Duration *')}</label>
                <select className="form-select" value={duration} onChange={(e) => setDuration(e.target.value)} required>
                  <option value="" disabled>{tr('Select duration')}</option>
                  <option value="Less than 1 day">{tr('Less than 1 day')}</option>
                  <option value="1 to 3 days">{tr('1 to 3 days')}</option>
                  <option value="4 to 7 days">{tr('4 to 7 days')}</option>
                  <option value="1 to 2 weeks">{tr('1 to 2 weeks')}</option>
                  <option value="More than 2 weeks">{tr('More than 2 weeks')}</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{tr('Severity *')}</label>
                <select className="form-select" value={severity} onChange={(e) => setSeverity(e.target.value)} required>
                  <option value="" disabled>{tr('Select severity')}</option>
                  <option value="Mild (manageable)">{tr('Mild (manageable)')}</option>
                  <option value="Moderate (interferes with routine)">{tr('Moderate (interferes with routine)')}</option>
                  <option value="Severe (unbearable)">{tr('Severe (unbearable)')}</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">{tr('Existing Chronic Conditions')}</label>
              <input
                type="text"
                className="form-input"
                placeholder={tr('e.g. Hypertension, diabetes')}
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">{tr('Current Medications')}</label>
              <input
                type="text"
                className="form-input"
                placeholder={tr('e.g. Telma 40, Metformin 500')}
                value={medications}
                onChange={(e) => setMedications(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">{tr('Known Drug Allergies')}</label>
              <input
                type="text"
                className="form-input"
                placeholder={tr('e.g. No known drug allergies, or Penicillin')}
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
              />
            </div>

            {intakeError && <div className="auth-error" role="alert">{intakeError}</div>}
            <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '12px' }} disabled={isSubmitting}>
              <span>{isSubmitting ? tr('Saving...') : tr('Save & Proceed to Report Upload')}</span>
              <ArrowRight size={16} />
            </button>
          </form>
          )}
        </div>
      )}

      {/* STEP 3: REPORT UPLOAD & SUMMARY PREVIEW */}
      {step === 3 && (
        <div>
          <div className="card" style={{ marginBottom: '24px' }}>
            <div className="card-title">
              <Upload size={20} style={{ color: '#2563eb' }} />
              <span>{tr('Step 3: Medical Report & Physical Paper Scan')}</span>
            </div>
            <div className="card-subtitle">
              {tr('Photograph paper prescriptions, lab printouts, or upload existing electronic documents.')}
            </div>

            <label style={{ display: 'flex', gap: '8px', alignItems: 'baseline', marginBottom: '16px' }}>
              <input type="checkbox" checked={allowGeminiOcr} onChange={event => setAllowGeminiOcr(event.target.checked)} />
              <span>Allow Google Gemini to read my JPG or PDF if local OCR struggles. The document will be shared with Google, and any medication suggestions require doctor review.</span>
            </label>

            {/* TWO CLEAR OPTIONS SELECTOR TABS */}
            <div style={{
              display: 'flex',
              background: '#f1f5f9',
              borderRadius: '12px',
              padding: '4px',
              marginBottom: '20px',
              gap: '4px'
            }}>
              <button
                type="button"
                onClick={() => {
                  setActiveUploadTab('camera');
                }}
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  border: 'none',
                  cursor: 'pointer',
                  background: activeUploadTab === 'camera' ? '#ffffff' : 'transparent',
                  color: activeUploadTab === 'camera' ? '#2563eb' : '#64748b',
                  boxShadow: activeUploadTab === 'camera' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                <Camera size={18} />
                <span>{tr('Take Photo of Report')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setActiveUploadTab('file');
                }}
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  border: 'none',
                  cursor: 'pointer',
                  background: activeUploadTab === 'file' ? '#ffffff' : 'transparent',
                  color: activeUploadTab === 'file' ? '#2563eb' : '#64748b',
                  boxShadow: activeUploadTab === 'file' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                <Upload size={18} />
                <span>{tr('Upload Existing File')}</span>
              </button>
            </div>

            {/* TAB 1: CAMERA SCAN WORKFLOW */}
            {activeUploadTab === 'camera' && (
              <div>
                {/* 1. Live Viewfinder View */}
                {isCameraActive && (
                  <div style={{
                    position: 'relative',
                    background: '#000000',
                    borderRadius: '16px',
                    overflow: 'hidden',
                    marginBottom: '16px',
                    textAlign: 'center'
                  }}>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      style={{
                        width: '100%',
                        maxHeight: '420px',
                        objectFit: 'contain',
                        display: 'block'
                      }}
                    />

                    {/* Framing Guide Overlay */}
                    <div style={{
                      position: 'absolute',
                      top: '15px',
                      bottom: '15px',
                      left: '20px',
                      right: '20px',
                      border: '2px dashed rgba(255,255,255,0.7)',
                      borderRadius: '12px',
                      pointerEvents: 'none',
                      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.35)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      padding: '12px'
                    }}>
                      <div style={{ color: '#ffffff', fontSize: '0.8rem', background: 'rgba(0,0,0,0.6)', padding: '4px 8px', borderRadius: '6px', alignSelf: 'flex-start' }}>
                        {tr('Align paper report page within frame')}
                      </div>
                      <div style={{ color: '#ffffff', fontSize: '0.75rem', background: 'rgba(0,0,0,0.6)', padding: '4px 8px', borderRadius: '6px', alignSelf: 'center' }}>
                        {tr('Hold still for best sharpness')}
                      </div>
                    </div>

                    {/* Camera Control Action Bar */}
                    <div style={{
                      position: 'absolute',
                      bottom: '24px',
                      left: 0,
                      right: 0,
                      display: 'flex',
                      justifyContent: 'center',
                      gap: '16px',
                      zIndex: 10
                    }}>
                      <button
                        type="button"
                        onClick={stopCamera}
                        style={{
                          background: 'rgba(15, 23, 42, 0.8)',
                          color: '#ffffff',
                          border: 'none',
                          padding: '10px 18px',
                          borderRadius: '9999px',
                          cursor: 'pointer',
                          fontWeight: 600,
                          fontSize: '0.84rem'
                        }}
                      >
                        {tr('Cancel')}
                      </button>

                      <button
                        type="button"
                        onClick={handleCaptureSnapshot}
                        disabled={!cameraReady}
                        style={{
                          background: '#2563eb',
                          color: '#ffffff',
                          border: '3px solid #ffffff',
                          padding: '10px 24px',
                          borderRadius: '9999px',
                          cursor: 'pointer',
                          fontWeight: 700,
                          fontSize: '0.92rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          boxShadow: '0 4px 14px rgba(0,0,0,0.3)'
                        }}
                      >
                        <Camera size={18} />
                        <span>{tr('Capture Page')} {uploadedPages.length + 1}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 2. Photo Staged Preview Before Upload */}
                {previewUrl && (
                  <div style={{
                    background: '#f8fafc',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: '16px',
                    padding: '20px',
                    marginBottom: '18px',
                    textAlign: 'center'
                  }}>
                    <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '8px', fontSize: '0.94rem' }}>
                      📸 {tr('Preview: Page')} {uploadedPages.length + 1}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '14px' }}>
                      {tr('Check if the text, tests, and numerical values are clearly legible before uploading.')}
                    </div>

                    <div style={{
                      maxWidth: '380px',
                      margin: '0 auto 16px',
                      borderRadius: '12px',
                      overflow: 'hidden',
                      boxShadow: '0 6px 18px rgba(0,0,0,0.08)',
                      border: '1px solid #e2e8f0'
                    }}>
                      <img
                        src={previewUrl}
                        alt={tr('Preview: Page')}
                        style={{ width: '100%', maxHeight: '360px', objectFit: 'contain', display: 'block', background: '#000' }}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleDiscardSnapshot}
                        disabled={isUploading}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                      >
                        <span>Remove photo</span>
                      </button>
                      <button type="button" className="btn-secondary" disabled={isUploading} onClick={() => {
                        handleDiscardSnapshot();
                        startCamera();
                      }}>
                        <RefreshCw size={15} />
                        <span>{tr('Retake Photo')}</span>
                      </button>

                      <button
                        type="button"
                        className="btn-primary"
                        onClick={handleUploadCapturedPage}
                        disabled={isUploading}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                      >
                        <Upload size={15} />
                        <span>{isUploading ? tr('Uploading & Processing...') : `${tr('Upload Page')} ${uploadedPages.length + 1}`}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 3. Launch In-Browser or Native Camera Options */}
                {!isCameraActive && !previewUrl && (
                  <div style={{
                    border: '2px dashed #93c5fd',
                    borderRadius: '16px',
                    padding: '28px 20px',
                    textAlign: 'center',
                    background: '#eff6ff',
                    marginBottom: '16px'
                  }}>
                    <Camera size={38} style={{ color: '#2563eb', margin: '0 auto 10px' }} />
                    <div style={{ fontWeight: 700, fontSize: '1rem', color: '#1e3a8a' }}>
                      {tr('Photograph Paper Report Page')} {uploadedPages.length + 1}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: '#3b82f6', maxWidth: '440px', margin: '6px auto 18px' }}>
                      {tr('Position your phone camera over the paper lab report or prescription to extract lab findings.')}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={startCamera}
                        disabled={cameraStarting}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                      >
                        <Camera size={16} />
                        <span>{tr('Launch Camera Viewfinder')}</span>
                      </button>

                      <label
                        className="btn-secondary"
                        style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                      >
                        <ImageIcon size={16} />
                        <span>{tr('Use Device Camera App')}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            if (e.target.files?.[0]) handleMobileCaptureFile(e.target.files[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    {cameraError && (
                      <div style={{
                        marginTop: '16px',
                        padding: '10px 14px',
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: '10px',
                        color: '#991b1b',
                        fontSize: '0.82rem',
                        textAlign: 'left'
                      }}>
                        ⚠️ {cameraError}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: UPLOAD EXISTING FILE (PDF / JPG / PNG) */}
            {activeUploadTab === 'file' && (
              <div style={{
                border: '2px dashed #cbd5e1',
                borderRadius: '16px',
                padding: '32px 20px',
                textAlign: 'center',
                background: '#f8fafc',
                marginBottom: '16px'
              }}>
                <Upload size={38} style={{ color: '#64748b', margin: '0 auto 10px' }} />
                <div style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
                  {tr('Select Medical Report Document')}
                </div>
                <div style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: '18px' }}>
                  {tr('PDF, JPG, JPEG, PNG (Single or Multi-page documents up to 15MB)')}
                </div>

                <label className="btn-primary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={16} />
                  <span>{tr('Browse Device Files')}</span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      if (e.target.files?.[0]) handleDirectFileUpload(e.target.files[0]);
                    }}
                  />
                </label>
              </div>
            )}

            {/* STATUS NOTIFICATION BAR */}
            {uploadStatus && (
              <div style={{
                padding: '12px 16px',
                background: uploadStatus.startsWith('❌') ? '#fef2f2' : (uploadStatus.startsWith('✅') ? '#f0fdf4' : '#f1f5f9'),
                border: uploadStatus.startsWith('❌') ? '1px solid #fecaca' : (uploadStatus.startsWith('✅') ? '1px solid #bbf7d0' : '1px solid #e2e8f0'),
                borderRadius: '12px',
                fontSize: '0.88rem',
                fontWeight: 600,
                color: uploadStatus.startsWith('❌') ? '#991b1b' : (uploadStatus.startsWith('✅') ? '#166534' : '#1e293b'),
                marginBottom: '16px'
              }}>
                {uploadStatus}
              </div>
            )}

            {/* MULTI-PAGE CAPTURED PAGES GALLERY / LIST */}
            {uploadedPages.length > 0 && (
              <div style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '14px',
                padding: '14px 18px',
                marginTop: '16px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                    📑 {tr('Document Pages Attached')} ({uploadedPages.length})
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#2563eb', fontWeight: 600 }}>
                    Group ID: {groupId.slice(0, 14)}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {uploadedPages.map((page, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        background: '#f8fafc',
                        borderRadius: '8px',
                        fontSize: '0.84rem'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                        <span style={{ fontWeight: 600, color: '#1e293b' }}>
                          {selectedLanguage === 'hi' ? `पृष्ठ ${page.pageNumber}: ${page.filename}` : selectedLanguage === 'kn' ? `ಪುಟ ${page.pageNumber}: ${page.filename}` : `Page ${page.pageNumber}: ${page.filename}`}
                        </span>
                      </div>
                      <div style={{ color: '#64748b', fontSize: '0.8rem' }}>
                        {page.extractionLabel || `${page.rowsCount || 0} ${tr('lab results extracted')}`}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Additional Page Call-to-action */}
                <div style={{ marginTop: '12px', textAlign: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveUploadTab('camera');
                      startCamera();
                    }}
                    style={{
                      background: 'transparent',
                      border: '1.5px dashed #3b82f6',
                      borderRadius: '8px',
                      color: '#2563eb',
                      padding: '8px 16px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <Plus size={15} />
                    <span>{tr('Photograph Page')} {uploadedPages.length + 1}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div style={{ textAlign: 'center', marginTop: '24px' }}>
            <button type="button" className="btn-success" onClick={() => setStep(4)}><CheckCircle2 size={18} /><span>{tr('Finish Check-in')}</span></button>
          </div>
        </div>
      )}

      {step === 4 && <div className="card patient-complete-card"><CheckCircle2 size={52} /><span className="eyebrow">{tr('Check-in submitted')}</span><h2>{selectedLanguage === 'hi' ? `आपका टोकन ${visit?.token_number} है` : selectedLanguage === 'kn' ? `ನಿಮ್ಮ ಟೋಕನ್ ${visit?.token_number}` : `Your token is ${visit?.token_number}`}</h2><p>{tr('Your intake and attached reports are ready for the care team. Please wait in the OPD lounge until your token is called.')}</p><div className="patient-complete-meta"><strong>{patient?.name}</strong><span>MRN {patient?.patient_id}</span></div><button type="button" className="btn-secondary" onClick={() => { sessionStorage.removeItem(FLOW_KEY); window.location.assign('/patient/check-in'); }}>{tr('Start another check-in')}</button></div>}
    </div>
  );
}
