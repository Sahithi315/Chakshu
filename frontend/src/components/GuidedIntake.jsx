import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

export function DictationButton({
  onTranscript, onListeningChange, disabled, language,
  startLabel = 'Use microphone', stopLabel = 'Stop listening', continuous = false,
}) {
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
    speech.continuous = continuous;
    const segments = [];
    let failed = false;
    speech.onresult = event => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) segments[index] = result[0].transcript.trim();
      }
    };
    speech.onerror = event => {
      failed = true;
      setError(event.error === 'not-allowed'
        ? 'Allow microphone access in your browser, then try again.'
        : 'Could not transcribe your speech. Try again or type your answer.');
    };
    speech.onend = () => {
      recognition.current = null;
      setListening(false);
      onListeningChange?.(false);
      const transcript = segments.filter(Boolean).join(' ');
      if (!failed && transcript) onTranscript(transcript);
      else if (!failed) setError('No speech was captured. Try again or type your answer.');
    };
    setError('');
    try {
      speech.start();
      setListening(true);
      onListeningChange?.(true);
    } catch {
      recognition.current = null;
      setError('Microphone unavailable. You can type your answer.');
    }
  }

  if (!SpeechRecognition) return <small>Voice input is unavailable in this browser. You can type your answer.</small>;
  return <div>
    <button type="button" className={continuous ? 'btn-primary' : 'btn-secondary'}
      aria-pressed={listening} disabled={disabled && !listening} onClick={startOrStop}>
      {listening ? <Square size={16} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
      {listening ? stopLabel : startLabel}
    </button>
    {error && <p role="status">{error}</p>}
  </div>;
}

export default function GuidedIntake({ reason, visitId, token, entries, onAnswer }) {
  const [question, setQuestion] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const request = useRef(null);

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
          visit_id: visitId, reason: reason.trim(), consent,
          answers: Object.fromEntries(answers.map(({ id, answer }) => [id, answer])),
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Questions unavailable');
      const data = await response.json();
      if (data.done) setDone(true);
      else setQuestion(data);
    } catch (failure) {
      if (failure.name !== 'AbortError') setError('Could not load a follow-up. Retry or continue with the form.');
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
  </fieldset>;
}
