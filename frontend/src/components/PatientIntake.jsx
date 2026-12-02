import React, { useState, useRef, useEffect } from 'react';
import { DictationButton } from './GuidedIntake';
import {
  User, ClipboardList, Upload, Camera, CheckCircle2, Sparkles,
  ArrowRight, ShieldCheck, AlertCircle, RefreshCw, X, Plus, FileText,
  Image as ImageIcon, Copy, Check, UserPlus, History, KeyRound, Search,
  MessageCircle
} from 'lucide-react';
import ChatIntake from './ChatIntake';

const FLOW_KEY = 'chakshu_patient_encounter';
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
  const [intakeMode, setIntakeMode] = useState('chat'); // 'chat' | 'form'
  const [chatCompleted, setChatCompleted] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState(() => {
    try {
      return localStorage.getItem('chakshu_patient_lang') || 'en';
    } catch {
      return 'en';
    }
  });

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
      setReasonSummaryMessage(error.message || 'Could not summarize the description.');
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
          symptoms_text: symptoms,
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
               'Patient OPD Check-In'}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              {selectedLanguage === 'hi' ? 'स्मार्ट क्लिनिकल चैटबॉट और रिपोर्ट विश्लेषण' :
               selectedLanguage === 'kn' ? 'ಸ್ಮಾರ್ಟ್ ಕ್ಲಿನಿಕಲ್ ಚಾಟ್‌ಬಾಟ್ ಮತ್ತು ವರದಿ ವಿಶ್ಲೇಷಣೆ' :
               'Smart Clinical Chatbot & Report Analysis'}
            </div>
          </div>
        </div>

        {/* Top-Right Language Selector (English / Hindi / Kannada) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155' }}>
            🌐 Language:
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
          { num: 1, label: '1. Register / Check-in' },
          { num: 2, label: '2. Intake Questions' },
          { num: 3, label: '3. Reports & Summary' },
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
                Registration Successful!
              </h2>
              <p style={{ color: '#475569', fontSize: '0.92rem', marginBottom: '18px' }}>
                Your Permanent Patient ID (MRN) has been assigned:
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
                  <span>{copiedMRN ? 'Copied!' : 'Copy Patient ID'}</span>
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
                📌 <strong>Please save this ID!</strong> You will use <strong>{patient?.patient_id}</strong> for future check-ins and to access your medical records without registering again.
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
                <span>Continue to Clinical Intake Questions</span>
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
                  <span>A. New Patient Registration</span>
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
                  <span>B. Returning Patient Check-in</span>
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
                    <span>New Patient Registration</span>
                  </div>
                  <div className="card-subtitle">
                    First time visiting our hospital? Register your details to receive your permanent Patient ID (MRN) and OPD token.
                  </div>

                  <form onSubmit={(e) => handleRegister(e)}>
                    <div className="form-group">
                      <label className="form-label">Mobile Phone Number (10 digits) *</label>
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
                      <label className="form-label">Full Name *</label>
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
                        <label className="form-label">Age *</label>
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
                        <label className="form-label">Gender *</label>
                        <select className="form-select" value={gender} onChange={(e) => setGender(e.target.value)} required>
                          <option value="" disabled>Select gender</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                    </div>

                    <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '12px' }} disabled={isSubmitting}>
                      <span>{isSubmitting ? 'Registering...' : 'Generate Patient ID & Issue OPD Token'}</span>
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
                    <span>Returning Patient Quick Check-in</span>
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
                      <label className="form-label">Permanent Patient ID (MRN) *</label>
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
                      <label className="form-label">Registered Mobile Number (Identity Verification) *</label>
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
                      <span>{isVerifyingReturning ? 'Verifying Identity...' : 'Verify & Continue to Intake Questions'}</span>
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
            <span>Step 2: Clinical Intake Questionnaire</span>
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
                <span>Welcome back, {patient?.name}! We found your previous medical records.</span>
              </div>
              <div>
                We identified <strong>{pastVisits.length} prior consultation(s)</strong> and past doctor notes on file for MRN <strong>{patient?.patient_id}</strong>.
                Your known chronic conditions and routine medications have been pre-filled below. Please update if anything has changed.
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
                    {selectedLanguage === 'hi' ? 'आपकी जानकारी सहेज ली गई है।' :
                     selectedLanguage === 'kn' ? 'ನಿಮ್ಮ ಮಾಹಿತಿ ಉಳಿಸಲಾಗಿದೆ.' :
                     'Your responses have been saved.'}
                  </strong>{' '}
                  {selectedLanguage === 'hi' ? 'रिपोर्ट अपलोड करने के लिए अगला क्लिक करें।' :
                   selectedLanguage === 'kn' ? 'ವರದಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ಮುಂದೆ ಕ್ಲಿಕ್ ಮಾಡಿ.' :
                   'Click Next to upload your reports.'}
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
                <span style={{ fontSize: '0.88rem', color: '#64748b' }}>Standard Intake Form</span>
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
                  <span>{chatCompleted ? 'Back to chatbot results' : 'Answer questions in chatbot'}</span>
                </button>
              </div>
            <fieldset className="form-group" style={{ padding: '12px 16px', border: '1px solid #bfdbfe', borderRadius: 12 }}>
              <legend className="form-label">Fill by voice</legend>
              <p>Choose your language, tap Speak to fill form, and describe why you came in. When you stop, we will fill in the English visit reason for you to review.</p>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <label htmlFor="dictation-language">Spoken language</label>
                <select id="dictation-language" value={dictationLanguage} disabled={recordingReason || summarizingReason}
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
              <small>Your browser may use an online speech service. The transcript is sent to Google Gemini to create the English summary.</small>
              {recordingReason && <p role="status">Microphone is on. Tap Stop and summarize when you finish.</p>}
              {summarizingReason && <p role="status">Creating your English visit reason...</p>}
            </fieldset>

            <div className="form-group">
              <label className="form-label" htmlFor="visit-description">Describe why you came to the hospital</label>
              <textarea
                id="visit-description"
                className="form-textarea"
                rows={3}
                placeholder="Type your description here, or use the microphone above."
                value={symptoms}
                readOnly={summarizingReason || recordingReason}
                onChange={(e) => setSymptoms(e.target.value)}
              />
              <div style={{ marginTop: 8 }}>
                <button type="button" className="btn-secondary"
                  disabled={recordingReason || summarizingReason || !symptoms.trim() || !visit?.visit_id || !patientToken}
                  onClick={() => summarizeReason(symptoms.trim())}>
                  Summarize typed description
                </button>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="visit-reason">Reason for your hospital visit (English) *</label>
              <input
                id="visit-reason"
                type="text"
                className="form-input"
                placeholder="Your English summary will appear here. You can also type it yourself."
                value={reason}
                readOnly={summarizingReason || recordingReason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={600}
                required
              />
              {reasonSummaryMessage && <p role="status">{reasonSummaryMessage}</p>}
            </div>


            <div className="responsive-two-column" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">Duration *</label>
                <select className="form-select" value={duration} onChange={(e) => setDuration(e.target.value)} required>
                  <option value="" disabled>Select duration</option>
                  <option value="Less than 1 day">Less than 1 day</option>
                  <option value="1 to 3 days">1 to 3 days</option>
                  <option value="4 to 7 days">4 to 7 days</option>
                  <option value="1 to 2 weeks">1 to 2 weeks</option>
                  <option value="More than 2 weeks">More than 2 weeks</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Severity *</label>
                <select className="form-select" value={severity} onChange={(e) => setSeverity(e.target.value)} required>
                  <option value="" disabled>Select severity</option>
                  <option value="Mild (manageable)">Mild (manageable)</option>
                  <option value="Moderate (interferes with routine)">Moderate (interferes with routine)</option>
                  <option value="Severe (unbearable)">Severe (unbearable)</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Existing Chronic Conditions</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. Hypertension, diabetes"
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Current Medications</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. Telma 40, Metformin 500"
                value={medications}
                onChange={(e) => setMedications(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Known Drug Allergies</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. No known drug allergies, or Penicillin"
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
              />
            </div>

            {intakeError && <div className="auth-error" role="alert">{intakeError}</div>}
            <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '12px' }} disabled={isSubmitting}>
              <span>{isSubmitting ? 'Saving...' : 'Save & Proceed to Report Upload'}</span>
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
              <span>Step 3: Medical Report & Physical Paper Scan</span>
            </div>
            <div className="card-subtitle">
              Photograph paper prescriptions, lab printouts, or upload existing electronic documents.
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
                <span>Take Photo of Report</span>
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
                <span>Upload Existing File</span>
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
                        Align paper report page within frame
                      </div>
                      <div style={{ color: '#ffffff', fontSize: '0.75rem', background: 'rgba(0,0,0,0.6)', padding: '4px 8px', borderRadius: '6px', alignSelf: 'center' }}>
                        Hold still for best sharpness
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
                        Cancel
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
                        <span>{cameraReady ? `Capture Page ${uploadedPages.length + 1}` : 'Waiting for camera preview...'}</span>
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
                      📸 Preview: Page {uploadedPages.length + 1}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '14px' }}>
                      Check if the text, tests, and numerical values are clearly legible before uploading.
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
                        alt="Captured report preview"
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
                        <span>Retake photo</span>
                      </button>

                      <button
                        type="button"
                        className="btn-primary"
                        onClick={handleUploadCapturedPage}
                        disabled={isUploading}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                      >
                        <Upload size={15} />
                        <span>{isUploading ? 'Saving photo...' : `Upload Page ${uploadedPages.length + 1}`}</span>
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
                      Photograph Paper Report Page {uploadedPages.length + 1}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: '#3b82f6', maxWidth: '440px', margin: '6px auto 18px' }}>
                      Position your phone camera over the paper lab report or prescription to extract medication details or lab results.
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
                        <span>{cameraStarting ? 'Opening camera...' : 'Open camera'}</span>
                      </button>

                      <label
                        className="btn-secondary"
                        style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                      >
                        <ImageIcon size={16} />
                        <span>Choose or take a photo</span>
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
                  Select Medical Report Document
                </div>
                <div style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: '18px' }}>
                  PDF, JPG, JPEG, PNG (Single or Multi-page documents up to 15MB)
                </div>

                <label className="btn-primary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={16} />
                  <span>Browse Device Files</span>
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
                    📑 Document Pages Attached ({uploadedPages.length})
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
                          Page {page.pageNumber}: {page.filename}
                        </span>
                      </div>
                      <div style={{ color: '#64748b', fontSize: '0.8rem' }}>
                        {page.extractionLabel}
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
                    <span>Photograph Page {uploadedPages.length + 1}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div style={{ textAlign: 'center', marginTop: '24px' }}>
            <button type="button" className="btn-success" onClick={() => setStep(4)}><CheckCircle2 size={18} /><span>Finish Check-in</span></button>
          </div>
        </div>
      )}

      {step === 4 && <div className="card patient-complete-card"><CheckCircle2 size={52} /><span className="eyebrow">Check-in submitted</span><h2>Your token is {visit?.token_number}</h2><p>Your intake and attached reports are ready for the care team. Please wait in the OPD lounge until your token is called.</p><div className="patient-complete-meta"><strong>{patient?.name}</strong><span>MRN {patient?.patient_id}</span></div><button type="button" className="btn-secondary" onClick={() => { sessionStorage.removeItem(FLOW_KEY); window.location.assign('/patient/check-in'); }}>Start another check-in</button></div>}
    </div>
  );
}
