import React, { useEffect, useRef, useState } from 'react';

export function DictationButton({ onTranscript, disabled, language }) {
<<<<<<< HEAD
  const locale = String(language || '').toLowerCase();
  const isHindi = locale.startsWith('hi');
  const isKannada = locale.startsWith('kn');
  const labels = isHindi
    ? { stop: 'सुनना बंद करें', start: 'माइक्रोफ़ोन उपयोग करें', error: 'आवाज़ लिखित रूप में नहीं बदली जा सकी। फिर से प्रयास करें या उत्तर टाइप करें।', unavailable: 'इस ब्राउज़र में आवाज़ से लिखना उपलब्ध नहीं है। आप उत्तर टाइप कर सकते हैं।', denied: 'माइक्रोफ़ोन उपलब्ध नहीं है। आप उत्तर टाइप कर सकते हैं।' }
    : isKannada
      ? { stop: 'ಆಲಿಸುವುದನ್ನು ನಿಲ್ಲಿಸಿ', start: 'ಮೈಕ್ರೊಫೋನ್ ಬಳಸಿ', error: 'ಮಾತನ್ನು ಬರಹವಾಗಿ ಪರಿವರ್ತಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಉತ್ತರವನ್ನು ಟೈಪ್ ಮಾಡಿ.', unavailable: 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಲಭ್ಯವಿಲ್ಲ. ಉತ್ತರವನ್ನು ಟೈಪ್ ಮಾಡಬಹುದು.', denied: 'ಮೈಕ್ರೊಫೋನ್ ಲಭ್ಯವಿಲ್ಲ. ಉತ್ತರವನ್ನು ಟೈಪ್ ಮಾಡಬಹುದು.' }
      : { stop: 'Stop listening', start: 'Use microphone', error: 'Could not transcribe your speech. Try again or type your answer.', unavailable: 'Voice input is unavailable in this browser. You can type your answer.', denied: 'Microphone unavailable. You can type your answer.' };
=======
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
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
<<<<<<< HEAD
    speech.onerror = () => setError(labels.error);
=======
    speech.onerror = () => setError('Could not transcribe your speech. Try again or type your answer.');
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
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
<<<<<<< HEAD
      setError(labels.denied);
    }
  }

  if (!SpeechRecognition) return <small>{labels.unavailable}</small>;
  return <div>
    <button type="button" className="btn-secondary" disabled={disabled} onClick={startOrStop}>
      {listening ? labels.stop : labels.start}
=======
      setError('Microphone unavailable. You can type your answer.');
    }
  }

  if (!SpeechRecognition) return <small>Voice input is unavailable in this browser. You can type your answer.</small>;
  return <div>
    <button type="button" className="btn-secondary" disabled={disabled} onClick={startOrStop}>
      {listening ? 'Stop listening' : 'Use microphone'}
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
    </button>
    {error && <p role="status">{error}</p>}
  </div>;
}

<<<<<<< HEAD
export default function GuidedIntake({ reason, visitId, token, entries, onAnswer, language = 'en-IN' }) {
=======
export default function GuidedIntake({ reason, visitId, token, entries, onAnswer }) {
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
  const [question, setQuestion] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const request = useRef(null);

<<<<<<< HEAD
  const isHi = Boolean(language && language.toLowerCase().startsWith('hi'));
  const isKn = Boolean(language && language.toLowerCase().startsWith('kn'));
  const localized = (hindi, kannada, english) => isHi ? hindi : isKn ? kannada : english;
=======
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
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
<<<<<<< HEAD
          visit_id: visitId,
          reason: reason.trim(),
          consent,
          language: isHi ? 'hi' : isKn ? 'kn' : 'en',
=======
          visit_id: visitId, reason: reason.trim(), consent,
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
          answers: Object.fromEntries(answers.map(({ id, answer }) => [id, answer])),
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Questions unavailable');
      const data = await response.json();
<<<<<<< HEAD
      if (data.done) {
        setDone(true);
      } else {
        setQuestion(data);
      }
    } catch (failure) {
      if (failure.name !== 'AbortError') {
        setError(localized('फॉलो-अप लोड नहीं हो सका। पुनः प्रयास करें या फॉर्म जारी रखें।', 'ಅನುಸರಣಾ ಪ್ರಶ್ನೆ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಫಾರ್ಮ್ ಮುಂದುವರಿಸಿ.', 'Could not load a follow-up. Retry or continue with the form.'));
      }
=======
      if (data.done) setDone(true);
      else setQuestion(data);
    } catch (failure) {
      if (failure.name !== 'AbortError') setError('Could not load a follow-up. Retry or continue with the form.');
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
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
<<<<<<< HEAD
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
    <legend>{localized('मार्गदर्शित प्रश्न', 'ಮಾರ್ಗದರ್ಶಿತ ಪ್ರಶ್ನೆಗಳು', 'Guided follow-up questions')}</legend>
    <p>
      {localized('ये वैकल्पिक प्रश्न आपकी देखभाल टीम को आपकी स्थिति समझने में मदद करते हैं। तुरंत सहायता चाहिए तो नर्स या स्टाफ को बताएँ।', 'ಈ ಐಚ್ಛಿಕ ಪ್ರಶ್ನೆಗಳು ನಿಮ್ಮ ಸ್ಥಿತಿಯನ್ನು ಆರೈಕೆ ತಂಡಕ್ಕೆ ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ಸಹಾಯ ಮಾಡುತ್ತವೆ. ತುರ್ತು ಸಹಾಯ ಬೇಕಾದರೆ ಸಿಬ್ಬಂದಿಗೆ ತಿಳಿಸಿ.', 'These optional questions help your care team understand what you’re experiencing. If you need urgent help, tell staff now.')}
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
        ⚠️ {question.urgent_notice || localized('कृपया तुरंत नर्स या अस्पताल स्टाफ को बताएँ।', 'ದಯವಿಟ್ಟು ತಕ್ಷಣ ನರ್ಸ್ ಅಥವಾ ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿಗೆ ತಿಳಿಸಿ.', 'Please tell the nurse or hospital staff right now.')}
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
            {localized('मैं अनुवर्ती प्रश्न चुनने के लिए अपनी जानकारी एआई सेवाओं (जैसे Google Gemini) के साथ साझा करने की सहमति देता/देती हूँ। उत्तर में नाम, फ़ोन नंबर या मरीज आईडी न लिखें।', 'ಅನುಸರಣಾ ಪ್ರಶ್ನೆಗಳನ್ನು ಆಯ್ಕೆಮಾಡಲು ನನ್ನ ಮಾಹಿತಿಯನ್ನು AI ಸೇವೆಗಳೊಂದಿಗೆ (Google Gemini ಮುಂತಾದವು) ಹಂಚಿಕೊಳ್ಳಲು ಒಪ್ಪುತ್ತೇನೆ. ಉತ್ತರದಲ್ಲಿ ಹೆಸರು, ಫೋನ್ ಸಂಖ್ಯೆ ಅಥವಾ ರೋಗಿ ID ಬರೆಯಬೇಡಿ.', 'I agree to share my visit reason and guided answers with AI services (Google Gemini, etc.) to select follow-up questions. Please leave names, contact details, and patient IDs out of your answers.')}
          </span>
        </label>
        {!consent && (
          <small style={{ color: '#4b5563', display: 'block', marginTop: 4, marginLeft: 24 }}>
            {localized('सहमति नहीं दी गई: केवल डिवाइस पर उपलब्ध प्रश्न उपयोग होंगे; बाहरी एआई सेवा नहीं।', 'ಒಪ್ಪಿಗೆ ನೀಡಿಲ್ಲ: ಸಾಧನದಲ್ಲಿರುವ ಪ್ರಶ್ನೆಗಳನ್ನಷ್ಟೇ ಬಳಸಲಾಗುತ್ತದೆ; ಬಾಹ್ಯ AI ಸೇವೆ ಬಳಸುವುದಿಲ್ಲ.', 'Consent declined: Built-in private questions will be used without external AI calls.')}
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
          ? localized('प्रश्न लोड हो रहा है…', 'ಪ್ರಶ್ನೆ ಲೋಡ್ ಆಗುತ್ತಿದೆ…', 'Loading question…')
          : entries.length
            ? localized('प्रश्न जारी रखें', 'ಪ್ರಶ್ನೆಗಳನ್ನು ಮುಂದುವರಿಸಿ', 'Continue questions')
            : localized('मार्गदर्शित प्रश्न शुरू करें', 'ಮಾರ್ಗದರ್ಶಿತ ಪ್ರಶ್ನೆಗಳನ್ನು ಪ್ರಾರಂಭಿಸಿ', 'Start guided questions')}
      </button>
    </div>}

    {question && <div>
      <label className="form-label" htmlFor="guided-intake-answer">
        {question.question}
        {question.source && (
          <span style={{ fontSize: '0.8rem', color: '#6b7280', marginLeft: 8 }}>
            ({question.source === 'builtin'
              ? localized('अंतर्निहित प्रश्न', 'ಅಂತರ್ನಿರ್ಮಿತ ಪ್ರಶ್ನೆ', 'Built-in question')
              : question.source === 'fallback'
                ? localized('अंतर्निहित विकल्प', 'ಅಂತರ್ನಿರ್ಮಿತ ಪರ್ಯಾಯ', 'Built-in fallback')
                : (isHi ? 'एआई सहायक' : isKn ? 'AI ಸಹಾಯಕ' : question.source)})
          </span>
        )}
      </label>
      <textarea
        id="guided-intake-answer"
        className="form-textarea"
        rows={2}
        maxLength={600}
        value={draft}
        placeholder={localized('अपना उत्तर यहाँ लिखें या बोलें…', 'ನಿಮ್ಮ ಉತ್ತರವನ್ನು ಇಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಹೇಳಿ…', 'Type or dictate your answer...')}
        onChange={(event) => setDraft(event.target.value)}
      />
      <small>
        {localized('आपका ब्राउज़र ऑनलाइन वाक् पहचान सेवा का उपयोग कर सकता है। आगे बढ़ने से पहले लिखे पाठ की जाँच करें।', 'ನಿಮ್ಮ ಬ್ರೌಸರ್ ಆನ್‌ಲೈನ್ ಧ್ವನಿ ಗುರುತಿಸುವ ಸೇವೆಯನ್ನು ಬಳಸಬಹುದು. ಮುಂದುವರಿಯುವ ಮೊದಲು ಪಠ್ಯ ಪರಿಶೀಲಿಸಿ.', 'Your browser may use an online speech service. Review the transcript before continuing.')}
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
          {localized('उत्तर इस्तेमाल करें', 'ಉತ್ತರ ಬಳಸಿ', 'Use answer')}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => respond('')}
        >
          {localized('प्रश्न छोड़ें', 'ಪ್ರಶ್ನೆ ಬಿಟ್ಟುಬಿಡಿ', 'Skip question')}
        </button>
      </div>
    </div>}

    {done && (
      <p role="status" style={{ color: '#166534', fontWeight: 500, marginTop: 8 }}>
        {localized('अनुवर्ती प्रश्न पूरे हो गए हैं। अपने उत्तर देखभाल टीम को भेजने के लिए फ़ॉर्म सहेजें।', 'ಅನುಸರಣಾ ಪ್ರಶ್ನೆಗಳು ಮುಗಿದಿವೆ. ನಿಮ್ಮ ಉತ್ತರಗಳನ್ನು ಆರೈಕೆ ತಂಡಕ್ಕೆ ಕಳುಹಿಸಲು ಫಾರ್ಮ್ ಉಳಿಸಿ.', 'Follow-up questions finished. Save the form to send your answers to the care team.')}
      </p>
    )}
    {error && <p role="status" style={{ color: '#b91c1c' }}>{error}</p>}
=======
    setQuestion(null);
    setDraft('');
    if (entries.length + 1 >= question.max_questions) setDone(true);
    else next([...entries, entry]);
  }

  return <fieldset className="form-group" style={{ padding: 16 }}>
    <legend>Guided follow-up questions</legend>
    <p>These optional questions help your care team understand what you’re experiencing. If you need urgent help, tell staff now.</p>
    {!done && !question && <label>
      <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} />
      {' '}I agree to share my visit reason and guided answers with Google Gemini to select follow-up questions.
      Please leave names, contact details, and patient IDs out of your answers.
    </label>}
    {entries.filter(({ answer }) => answer).map(({ id, question: prompt, answer }) =>
      <p key={id}><strong>{prompt}</strong><br />{answer}</p>
    )}
    {!question && !done && <div style={{ marginTop: 8 }}>
      <button type="button" className="btn-secondary"
        disabled={busy || !consent || !reason.trim() || !token}
        onClick={() => next(entries)}>
        {busy ? 'Loading question…' : entries.length ? 'Continue questions' : 'Start guided questions'}
      </button>
    </div>}
    {question && <div>
      <label className="form-label" htmlFor="guided-intake-answer">{question.question}</label>
      <textarea id="guided-intake-answer" className="form-textarea" rows={2}
        maxLength={600} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <small>Your browser may use an online speech service. Review the transcript before continuing.</small>
      <DictationButton onTranscript={(text) => setDraft((previous) =>
        [previous.trim(), text.trim()].filter(Boolean).join(' ').slice(0, 600))} />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button type="button" className="btn-secondary" disabled={!draft.trim()}
          onClick={() => respond(draft.trim())}>Use answer</button>
        <button type="button" className="btn-secondary" onClick={() => respond('')}>Skip question</button>
      </div>
    </div>}
    {done && <p role="status">Follow-up questions finished. Save the form to send your answers to the care team.</p>}
    {error && <p role="status">{error}</p>}
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
  </fieldset>;
}
