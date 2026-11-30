import React, { useEffect, useRef, useState } from 'react';

export function DictationButton({ onTranscript, disabled, language }) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = useRef(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => {
    const speech = recognition.current;
    if (speech) {
      speech.onend = speech.onerror = speech.onresult = null;
      speech.abort();
    }
  }, []);

  function startOrStop() {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    const speech = new SpeechRecognition();
    recognition.current = speech;
    speech.lang = language || document.documentElement.lang || 'en-IN';
    speech.onresult = (event) => onTranscript(event.results[0][0].transcript);
    speech.onerror = () => setError('Could not transcribe your speech. Try again or type your answer.');
    speech.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    setError('');
    try {
      speech.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setError('Microphone unavailable. You can type your answer.');
    }
  }

  if (!SpeechRecognition) return <small>Voice input is unavailable in this browser. You can type your answer.</small>;
  return <div>
    <button type="button" className="btn-secondary" disabled={disabled} onClick={startOrStop}>
      {listening ? 'Stop listening' : 'Use microphone'}
    </button>
    {error && <p role="status">{error}</p>}
  </div>;
}

export default function GuidedIntake({ reason, visitId, token, entries, onAnswer, language = 'en-IN' }) {
  const [question, setQuestion] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const request = useRef(null);

  const isHi = Boolean(language && language.toLowerCase().startsWith('hi'));

  useEffect(() => () => request.current?.abort(), []);

  async function next(answers) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/intake/question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          visit_id: visitId,
          reason: reason.trim(),
          consent,
          language: isHi ? 'hi' : 'en',
          answers: Object.fromEntries(answers.map(({ id, answer }) => [id, answer])),
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Questions unavailable');
      const data = await response.json();
      if (data.done) {
        setDone(true);
      } else {
        setQuestion(data);
      }
    } catch (failure) {
      if (failure.name !== 'AbortError') {
        setError(isHi ? 'फॉलो-अप लोड नहीं हो सका। पुनः प्रयास करें या फॉर्म जारी रखें।' : 'Could not load a follow-up. Retry or continue with the form.');
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function respond(answer) {
    const entry = { id: question.question_id, question: question.question, answer };
    onAnswer(entry);
    const maxQ = question.max_questions || 3;
    setQuestion(null);
    setDraft('');
    if (entries.length + 1 >= maxQ) {
      setDone(true);
    } else {
      next([...entries, entry]);
    }
  }

  return <fieldset className="form-group" style={{ padding: 16 }}>
    <legend>{isHi ? 'मार्गदर्शित प्रश्न (Guided Questions)' : 'Guided follow-up questions'}</legend>
    <p>
      {isHi
        ? 'यह वैकल्पिक प्रश्न आपकी केयर टीम को आपकी स्थिति समझने में मदद करते हैं। यदि आपको आपातकालीन सहायता की आवश्यकता है, तो तुरंत नर्स या स्टाफ को बताएं।'
        : 'These optional questions help your care team understand what you’re experiencing. If you need urgent help, tell staff now.'}
    </p>

    {/* Urgent warning prompt */}
    {question?.urgent && (
      <div role="alert" style={{
        background: '#fef2f2',
        border: '2px solid #ef4444',
        borderRadius: 8,
        padding: '12px 16px',
        color: '#991b1b',
        marginBottom: 14,
        fontWeight: 600,
      }}>
        ⚠️ {question.urgent_notice || (isHi ? 'कृपया तुरंत नर्स या अस्पताल स्टाफ को बताएं।' : 'Please tell the nurse or hospital staff right now.')}
      </div>
    )}

    {!done && !question && (
      <div style={{ marginBottom: 12 }}>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={consent}
            disabled={busy}
            onChange={(event) => setConsent(event.target.checked)}
            style={{ marginTop: 3 }}
          />
          <span>
            {isHi
              ? 'मैं अनुवर्ती प्रश्नों के चयन हेतु एआई (Google Gemini आदि) के साथ अपनी जानकारी साझा करने की सहमति देता/देती हूँ। (नाम, फोन नंबर या मरीज आईडी शामिल न करें)'
              : 'I agree to share my visit reason and guided answers with AI services (Google Gemini, etc.) to select follow-up questions. Please leave names, contact details, and patient IDs out of your answers.'}
          </span>
        </label>
        {!consent && (
          <small style={{ color: '#4b5563', display: 'block', marginTop: 4, marginLeft: 24 }}>
            {isHi
              ? 'सहमति नहीं दी गई: आपके डिवाइस पर केवल अंतर्निहित (निजी) प्रश्नों का उपयोग किया जाएगा।'
              : 'Consent declined: Built-in private questions will be used without external AI calls.'}
          </small>
        )}
      </div>
    )}

    {entries.filter(({ answer }) => answer).map(({ id, question: prompt, answer }) =>
      <p key={id}><strong>{prompt}</strong><br />{answer}</p>
    )}

    {!question && !done && <div style={{ marginTop: 8 }}>
      <button
        type="button"
        className="btn-secondary"
        disabled={busy || !reason.trim() || !token}
        onClick={() => next(entries)}
      >
        {busy
          ? (isHi ? 'प्रश्न लोड हो रहा है…' : 'Loading question…')
          : entries.length
            ? (isHi ? 'प्रश्न जारी रखें' : 'Continue questions')
            : (isHi ? 'मार्गदर्शित प्रश्न शुरू करें' : 'Start guided questions')}
      </button>
    </div>}

    {question && <div>
      <label className="form-label" htmlFor="guided-intake-answer">
        {question.question}
        {question.source && (
          <span style={{ fontSize: '0.8rem', color: '#6b7280', marginLeft: 8 }}>
            ({question.source === 'builtin'
              ? (isHi ? 'अंतर्निहित प्रश्न' : 'Built-in question')
              : question.source === 'fallback'
                ? (isHi ? 'सुरक्षित विकल्प' : 'Built-in fallback')
                : (isHi ? 'एआई सहायक' : question.source)})
          </span>
        )}
      </label>
      <textarea
        id="guided-intake-answer"
        className="form-textarea"
        rows={2}
        maxLength={600}
        value={draft}
        placeholder={isHi ? 'अपना उत्तर यहाँ लिखें या बोलें...' : 'Type or dictate your answer...'}
        onChange={(event) => setDraft(event.target.value)}
      />
      <small>
        {isHi
          ? 'आपका ब्राउज़र ऑनलाइन वाक् पहचान सेवा का उपयोग कर सकता है। आगे बढ़ने से पहले समीक्षा करें।'
          : 'Your browser may use an online speech service. Review the transcript before continuing.'}
      </small>
      <DictationButton
        language={language}
        onTranscript={(text) => setDraft((previous) =>
          [previous.trim(), text.trim()].filter(Boolean).join(' ').slice(0, 600))}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button
          type="button"
          className="btn-secondary"
          disabled={!draft.trim()}
          onClick={() => respond(draft.trim())}
        >
          {isHi ? 'उत्तर दर्ज करें' : 'Use answer'}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => respond('')}
        >
          {isHi ? 'प्रश्न छोड़ें (Skip)' : 'Skip question'}
        </button>
      </div>
    </div>}

    {done && (
      <p role="status" style={{ color: '#166534', fontWeight: 500, marginTop: 8 }}>
        {isHi
          ? 'फॉलो-अप प्रश्न पूरे हो गए हैं। केयर टीम को अपने उत्तर भेजने के लिए फॉर्म सेव करें।'
          : 'Follow-up questions finished. Save the form to send your answers to the care team.'}
      </p>
    )}
    {error && <p role="status" style={{ color: '#b91c1c' }}>{error}</p>}
  </fieldset>;
}
