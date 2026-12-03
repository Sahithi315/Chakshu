import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, Send, AlertTriangle, CheckCircle2, Loader2, ChevronRight, CornerDownLeft, FastForward } from 'lucide-react';

/**
 * ChatIntake — Patient-facing clinical chatbot for minimum-questions intake.
 * Design: soft blue #edf4fa, rounded cards, pill buttons (CareVision design system).
 * Multilingual support: English, Hindi (हिन्दी), and Kannada (ಕನ್ನಡ).
 *
 * Props:
 *   visit        — { visit_id, patient_id }
 *   patientToken — bearer token for API auth
 *   language     — 'en' | 'hi' | 'kn'
 *   onComplete   — called with structured_intake when done
 *   onFallback   — called to switch to manual form mode
 */
export default function ChatIntake({ visit, patientToken, language = 'en', onComplete, onFallback }) {
  const [messages, setMessages] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [inputText, setInputText] = useState('');
  const [quickReplies, setQuickReplies] = useState([]);
  const [inputType, setInputType] = useState('text');
  const [severity, setSeverity] = useState(5);
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [isEmergency, setIsEmergency] = useState(false);
  const [error, setError] = useState(null);
  const [questionNumber, setQuestionNumber] = useState(0);
  const [maxQuestions, setMaxQuestions] = useState(6);
  const [started, setStarted] = useState(false);

  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  const langKey = (language || 'en').toLowerCase().startsWith('hi')
    ? 'hi'
    : (language || 'en').toLowerCase().startsWith('kn')
    ? 'kn'
    : 'en';

  const t = {
    en: {
      title: 'CareVision Intake Chatbot',
      subtitle: 'Answer a few short questions to help the doctor prepare for your visit.',
      startBtn: 'Start Intake Chat',
      retryBtn: 'Retry Chatbot',
      startError: 'Could not start the chatbot. Try again or fill out the standard form.',
      formBtn: 'Fill out standard form instead',
      starting: 'Starting your check-in…',
      qProgress: (num, max) => `Question ${num} of up to ${max}`,
      placeholder: 'Type your answer here...',
      send: 'Send',
      skip: 'Skip question',
      doneBtn: "That's all / Done",
      severityLabel: 'Symptom severity',
      severityNone: '0 - None',
      severityWorst: '10 - Worst',
      sendRating: 'Send rating',
      emergency: 'Please tell the nurse right now.',
      connectionError: 'Could not connect. Please check your connection and try again.',
      completed: 'Thank you! Your responses have been saved and shared with your care team.',
    },
    hi: {
      title: 'केयरविज़न क्लिनिकल चैटबॉट',
      subtitle: 'डॉक्टर को आपकी जांच की तैयारी में मदद करने के लिए कुछ संक्षिप्त प्रश्नों के उत्तर दें।',
      startBtn: 'चैट शुरू करें',
      retryBtn: 'चैटबॉट पुनः प्रयास करें',
      startError: 'चैटबॉट शुरू नहीं हो सका। पुनः प्रयास करें या मानक फॉर्म भरें।',
      formBtn: 'इसके बजाय मानक फॉर्म भरें',
      starting: 'चेक-इन शुरू हो रहा है…',
      qProgress: (num, max) => `प्रश्न ${num} (अधिकतम ${max} में से)`,
      placeholder: 'अपना उत्तर यहाँ लिखें...',
      send: 'भेजें',
      skip: 'प्रश्न छोड़ें',
      doneBtn: 'बस इतना ही / पूर्ण',
      severityLabel: 'लक्षणों की गंभीरता',
      severityNone: '0 - कोई नहीं',
      severityWorst: '10 - अत्यधिक गंभीर',
      sendRating: 'रेटिंग भेजें',
      emergency: 'कृपया तुरंत नर्स या अस्पताल स्टाफ को बताएं।',
      connectionError: 'सर्वर से संपर्क नहीं हो सका। पुनः प्रयास करें।',
      completed: 'धन्यवाद! आपकी जानकारी सहेज ली गई है और केयर टीम को भेज दी गई है।',
    },
    kn: {
      title: 'ಕೇರ್‌ವಿಷನ್ ಇಂಟೇಕ್ ಚಾಟ್‌ಬಾಟ್',
      subtitle: 'ನಿಮ್ಮ ಭೇಟಿಗೆ ವೈದ್ಯರು ಸಿದ್ಧರಾಗಲು ಸಹಾಯ ಮಾಡಲು ಕೆಲವು ಸಣ್ಣ ಪ್ರಶ್ನೆಗಳಿಗೆ ಉತ್ತರಿಸಿ.',
      startBtn: 'ಚಾಟ್ ಪ್ರಾರಂಭಿಸಿ',
      retryBtn: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
      startError: 'ಚಾಟ್‌ಬಾಟ್ ಪ್ರಾರಂಭಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಫಾರ್ಮ್ ಭರ್ತಿ ಮಾಡಿ.',
      formBtn: 'ಬದಲಿಗೆ ಸಾಮಾನ್ಯ ಫಾರ್ಮ್ ಭರ್ತಿ ಮಾಡಿ',
      starting: 'ಚೆಕ್-ಇನ್ ಪ್ರಾರಂಭವಾಗುತ್ತಿದೆ…',
      qProgress: (num, max) => `ಪ್ರಶ್ನೆ ${num} (ಗರಿಷ್ಠ ${max} ರಲ್ಲಿ)`,
      placeholder: 'ನಿಮ್ಮ ಉತ್ತರವನ್ನು ಇಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ...',
      send: 'ಕಳುಹಿಸಿ',
      skip: 'ಪ್ರಶ್ನೆ ಬಿಟ್ಟುಬಿಡಿ',
      doneBtn: 'ಇಷ್ಟೇ / ಮುಗಿಯಿತು',
      severityLabel: 'ಲಕ್ಷಣಗಳ ತೀವ್ರತೆ',
      severityNone: '0 - ಇಲ್ಲ',
      severityWorst: '10 - ಅತ್ಯಂತ ತೀವ್ರ',
      sendRating: 'ರೇಟಿಂಗ್ ಕಳುಹಿಸಿ',
      emergency: 'ದಯವಿಟ್ಟು ತಕ್ಷಣವೇ ನರ್ಸ್ ಅಥವಾ ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿಗೆ ತಿಳಿಸಿ.',
      connectionError: 'ಸಂಪರ್ಕ ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ಮರುಪ್ರಯತ್ನಿಸಿ.',
      completed: 'ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಮಾಹಿತಿಯನ್ನು ಉಳಿಸಲಾಗಿದೆ ಮತ್ತು ಆರೈಕೆ ತಂಡದೊಂದಿಗೆ ಹಂಚಿಕೊಳ್ಳಲಾಗಿದೆ.',
    },
  }[langKey];

  // Auto-scroll to bottom when messages update
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, isSending]);

  // Translate first question dynamically if patient switches language before responding
  useEffect(() => {
    if (sessionId && messages.length === 1 && messages[0].role === 'assistant') {
      const firstQMap = {
        en: 'In a few words, what is the main reason for your visit today?',
        hi: 'कुछ शब्दों में बताएं, आज आपके अस्पताल आने का मुख्य कारण क्या है?',
        kn: 'ಕೆಲವೇ ಪದಗಳಲ್ಲಿ ತಿಳಿಸಿ, ಇಂದು ನಿಮ್ಮ ಆಸ್ಪತ್ರೆ ಭೇಟಿಯ ಮುಖ್ಯ ಕಾರಣವೇನು?',
      };
      if (firstQMap[langKey]) {
        setMessages([{ role: 'assistant', content: firstQMap[langKey], id: messages[0].id }]);
      }
    }
  }, [langKey, sessionId]);

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${patientToken}`,
  };

  const startSession = async () => {
    setIsLoading(true);
    setError(null);
    setStarted(true);
    try {
      const res = await fetch('/api/chat/start', {
        method: 'POST',
        headers,
        body: JSON.stringify({ language: langKey }),
      });
      if (!res.ok) throw new Error('Failed to start chat session');
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setSessionId(data.session_id);
      setMaxQuestions(data.max_questions || 6);
      setQuestionNumber(data.question_number || 1);
      setQuickReplies(data.quick_replies || []);
      setInputType(data.input_type || 'text');
      setMessages([{ role: 'assistant', content: data.question, id: Date.now() }]);
    } catch (err) {
      console.warn('[ChatIntake] Start failed:', err);
      setStarted(false);
      setError(t.startError);
    } finally {
      setIsLoading(false);
    }
  };

  const sendMessage = async (text) => {
    if (!text.trim() || isSending || isDone) return;
    const userMsg = { role: 'patient', content: text, id: Date.now() };
    const previousReplies = quickReplies;
    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setQuickReplies([]);
    setIsSending(true);
    setError(null);

    try {
      const res = await fetch('/api/chat/message', {
        method: 'POST',
        headers,
        body: JSON.stringify({ session_id: sessionId, message: text, language: langKey }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Could not send message');

      if (data.emergency) {
        setIsEmergency(true);
        setIsDone(true);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: data.message || t.emergency,
            id: Date.now(),
            isEmergency: true,
          },
        ]);
        return;
      }

      if (data.done) {
        setIsDone(true);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: data.message || t.completed,
            id: Date.now(),
            isDone: true,
          },
        ]);
        onComplete && onComplete(data.structured_intake || {});
        return;
      }

      if (data.question) {
        setQuestionNumber(data.question_number || questionNumber + 1);
        setQuickReplies(data.quick_replies || []);
        setInputType(data.input_type || 'text');
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: data.question,
            id: Date.now(),
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => prev.filter((message) => message !== userMsg));
      setQuickReplies(previousReplies);
      setInputText(text);
      console.error('[ChatIntake] Message send failed:', err);
      setError(t.connectionError);
    } finally {
      setIsSending(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage(inputText);
  };

  const handleQuickReply = (reply) => {
    sendMessage(reply);
  };

  const handleSkip = () => {
    sendMessage('skip');
  };

  const handleDoneEarly = () => {
    sendMessage("that's all / done");
  };

  // ---- Render: not started yet ----
  if (!started) {
    return (
      <div style={styles.container}>
        <div style={styles.card}>
          <div style={styles.headerRow}>
            <div style={styles.iconCircle}>
              <MessageCircle size={22} color="#2563eb" />
            </div>
            <div>
              <div style={styles.headerTitle}>{t.title}</div>
              <div style={styles.headerSub}>{t.subtitle}</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button style={styles.startBtn} onClick={startSession}>
              <span>{error ? t.retryBtn : t.startBtn}</span>
              <ChevronRight size={16} style={{ marginLeft: 4 }} />
            </button>
            {onFallback && (
              <button style={styles.linkBtn} onClick={onFallback}>
                {t.formBtn}
              </button>
            )}
          </div>
          {error && <p role="alert" style={{ color: '#b91c1c', marginTop: 10, fontSize: '0.88rem' }}>{error}</p>}
        </div>
      </div>
    );
  }

  // ---- Render: loading first question ----
  if (isLoading) {
    return (
      <div style={styles.container}>
        <div style={{ ...styles.card, alignItems: 'center', textAlign: 'center', padding: '36px 16px' }}>
          <Loader2 size={32} color="#2563eb" style={{ animation: 'spin 1s linear infinite' }} />
          <p style={{ color: '#475569', marginTop: 14, fontWeight: 600 }}>{t.starting}</p>
        </div>
      </div>
    );
  }

  // ---- Render: active chat ----
  return (
    <div style={styles.container}>
      {/* Progress indicator */}
      {!isDone && (
        <div style={styles.progress}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={styles.progressText}>
              {t.qProgress(questionNumber, maxQuestions)}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                style={styles.actionPillBtn}
                onClick={handleSkip}
                disabled={isSending}
                title="Skip this question"
              >
                <FastForward size={13} style={{ marginRight: 3 }} />
                <span>{t.skip}</span>
              </button>
              <button
                type="button"
                style={styles.actionPillBtn}
                onClick={handleDoneEarly}
                disabled={isSending}
                title="Finish early"
              >
                <span>{t.doneBtn}</span>
              </button>
            </div>
          </div>
          <div style={styles.progressBar}>
            <div
              style={{
                ...styles.progressFill,
                width: `${Math.min(100, (questionNumber / maxQuestions) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Messages List */}
      <div style={styles.messageList}>
        {messages.map((msg) => (
          <div
            key={msg.id}
            style={msg.role === 'patient' ? styles.patientMsg : styles.assistantMsg}
          >
            {msg.isEmergency && (
              <div style={styles.emergencyBanner}>
                <AlertTriangle size={20} color="#b91c1c" style={{ marginRight: 8, flexShrink: 0 }} />
                <span><strong>{msg.content}</strong></span>
              </div>
            )}
            {msg.isDone && (
              <div style={styles.doneBanner}>
                <CheckCircle2 size={20} color="#15803d" style={{ marginRight: 8, flexShrink: 0 }} />
                <span><strong>{msg.content}</strong></span>
              </div>
            )}
            {!msg.isEmergency && !msg.isDone && (
              <div style={msg.role === 'patient' ? styles.patientBubble : styles.assistantBubble}>
                {msg.content}
              </div>
            )}
          </div>
        ))}

        {/* Typing indicator */}
        {isSending && (
          <div style={styles.assistantMsg}>
            <div style={styles.typingIndicator}>
              <span style={styles.dot} />
              <span style={{ ...styles.dot, animationDelay: '0.15s' }} />
              <span style={{ ...styles.dot, animationDelay: '0.3s' }} />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick reply pills */}
      {!isDone && quickReplies.length > 0 && (
        <div style={styles.quickReplies}>
          {quickReplies.map((reply, i) => (
            <button
              key={i}
              style={styles.quickReplyBtn}
              onClick={() => handleQuickReply(reply)}
              disabled={isSending}
            >
              {reply}
            </button>
          ))}
        </div>
      )}

      {/* Severity slider input */}
      {!isDone && inputType === 'severity' && (
        <form onSubmit={(event) => { event.preventDefault(); sendMessage(`${severity}/10`); }} style={{ padding: '12px 16px', background: '#fff', borderRadius: '12px', border: '1px solid #bfdbfe', marginBottom: 10 }}>
          <label htmlFor="chat-severity" style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, marginBottom: 6 }}>
            <span>{t.severityLabel}</span><strong>{severity}/10</strong>
          </label>
          <input id="chat-severity" type="range" min="0" max="10" step="1" value={severity}
            onChange={(event) => setSeverity(Number(event.target.value))}
            disabled={isSending} style={{ width: '100%', accentColor: '#2563eb' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#475569' }}>
            <span>{t.severityNone}</span><span>{t.severityWorst}</span>
          </div>
          <button type="submit" className="btn-primary" disabled={isSending} style={{ marginTop: 10 }}>{t.sendRating}</button>
        </form>
      )}

      {/* Text input */}
      {!isDone && inputType !== 'severity' && (
        <form style={styles.inputRow} onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            type="text"
            style={styles.input}
            placeholder={t.placeholder}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isSending}
            maxLength={2000}
          />
          <button
            type="submit"
            style={styles.sendBtn}
            disabled={!inputText.trim() || isSending}
            title={t.send}
          >
            <Send size={16} />
          </button>
        </form>
      )}

      {error && <div style={styles.errorBanner}>{error}</div>}

      {/* Fallback to form link */}
      {!isDone && onFallback && (
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          <button type="button" style={styles.switchLink} onClick={onFallback}>
            {t.formBtn}
          </button>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    background: '#edf4fa',
    borderRadius: '16px',
    border: '1.5px solid #bfdbfe',
    padding: '16px',
    fontFamily: 'inherit',
    boxShadow: '0 4px 14px rgba(37,99,235,0.06)',
  },
  card: {
    background: '#ffffff',
    borderRadius: '14px',
    padding: '20px',
    border: '1px solid #dbeafe',
  },
  headerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  iconCircle: {
    width: '42px',
    height: '42px',
    borderRadius: '50%',
    background: '#dbeafe',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerTitle: {
    fontSize: '1.05rem',
    fontWeight: 700,
    color: '#1e3a8a',
  },
  headerSub: {
    fontSize: '0.86rem',
    color: '#475569',
    marginTop: '2px',
  },
  startBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    background: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '10px',
    padding: '10px 18px',
    fontWeight: 700,
    fontSize: '0.9rem',
    cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(37,99,235,0.25)',
  },
  linkBtn: {
    background: 'transparent',
    color: '#475569',
    border: '1px solid #cbd5e1',
    borderRadius: '10px',
    padding: '10px 16px',
    fontWeight: 600,
    fontSize: '0.88rem',
    cursor: 'pointer',
  },
  progress: {
    marginBottom: '12px',
  },
  progressText: {
    fontSize: '0.8rem',
    fontWeight: 700,
    color: '#1e40af',
  },
  actionPillBtn: {
    background: '#ffffff',
    border: '1px solid #cbd5e1',
    borderRadius: '9999px',
    padding: '2px 8px',
    fontSize: '0.75rem',
    fontWeight: 600,
    color: '#475569',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  progressBar: {
    height: '6px',
    background: '#dbeafe',
    borderRadius: '9999px',
    overflow: 'hidden',
    marginTop: '6px',
  },
  progressFill: {
    height: '100%',
    background: '#2563eb',
    borderRadius: '9999px',
    transition: 'width 0.3s ease',
  },
  messageList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    maxHeight: '360px',
    overflowY: 'auto',
    padding: '8px 4px',
    marginBottom: '10px',
  },
  patientMsg: {
    display: 'flex',
    justifyContent: 'flex-end',
  },
  assistantMsg: {
    display: 'flex',
    justifyContent: 'flex-start',
  },
  patientBubble: {
    background: '#2563eb',
    color: '#ffffff',
    borderRadius: '16px 16px 4px 16px',
    padding: '10px 16px',
    fontSize: '0.92rem',
    lineHeight: 1.45,
    maxWidth: '78%',
    boxShadow: '0 2px 6px rgba(37,99,235,0.15)',
  },
  assistantBubble: {
    background: '#ffffff',
    color: '#0f172a',
    borderRadius: '16px 16px 16px 4px',
    padding: '11px 16px',
    fontSize: '0.92rem',
    lineHeight: 1.45,
    maxWidth: '82%',
    border: '1px solid #bfdbfe',
    boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
    fontWeight: 500,
  },
  emergencyBanner: {
    display: 'flex',
    alignItems: 'center',
    background: '#fef2f2',
    border: '2px solid #ef4444',
    borderRadius: '12px',
    padding: '12px 16px',
    color: '#991b1b',
    fontSize: '0.92rem',
    width: '100%',
  },
  doneBanner: {
    display: 'flex',
    alignItems: 'center',
    background: '#f0fdf4',
    border: '1.5px solid #86efac',
    borderRadius: '12px',
    padding: '12px 16px',
    color: '#166534',
    fontSize: '0.92rem',
    width: '100%',
  },
  quickReplies: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
    marginBottom: '10px',
  },
  quickReplyBtn: {
    background: '#ffffff',
    border: '1.5px solid #93c5fd',
    borderRadius: '9999px',
    padding: '6px 14px',
    fontSize: '0.82rem',
    fontWeight: 600,
    color: '#1d4ed8',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  inputRow: {
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    padding: '10px 14px',
    borderRadius: '12px',
    border: '1.5px solid #cbd5e1',
    fontSize: '0.92rem',
    outline: 'none',
    background: '#ffffff',
  },
  sendBtn: {
    background: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '12px',
    width: '42px',
    height: '42px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    flexShrink: 0,
  },
  typingIndicator: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '10px 14px',
    background: '#ffffff',
    borderRadius: '16px',
    border: '1px solid #bfdbfe',
  },
  dot: {
    width: '7px',
    height: '7px',
    borderRadius: '50%',
    background: '#3b82f6',
    animation: 'bounce 1s infinite alternate',
  },
  errorBanner: {
    marginTop: '8px',
    color: '#b91c1c',
    fontSize: '0.82rem',
    textAlign: 'center',
    fontWeight: 600,
  },
  switchLink: {
    background: 'none',
    border: 'none',
    color: '#2563eb',
    fontSize: '0.82rem',
    cursor: 'pointer',
    textDecoration: 'underline',
  },
};
