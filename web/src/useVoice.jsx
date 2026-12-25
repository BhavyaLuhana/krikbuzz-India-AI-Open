import { useEffect, useRef, useState } from 'react';
import { chooseVoice, speechError, spokenAnswer, transcript } from './voice.mjs';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const canListen = window.isSecureContext && typeof Recognition === 'function';
const canSpeak = typeof window.SpeechSynthesisUtterance === 'function' && !!window.speechSynthesis;
const playbackError = 'Could not read the answer aloud. Check your device voices or read the text below.';

export function useVoice({input, active, navigation, onTranscript}) {
  const [locale, setLocale] = useState('en-IN');
  const [autoRead, setAutoRead] = useState(false);
  const [message, setMessage] = useState('');
  const [phase, setPhase] = useState('idle');
  const [speaking, setSpeaking] = useState(false);
  const capture = useRef(null);
  const playback = useRef(null);
  const generation = useRef(0);

  function visible() {
    return !document.hidden && navigator.onLine && input.current?.getClientRects().length > 0;
  }

  function stopReading() {
    const current = playback.current;
    if (!current) return;
    playback.current = null;
    clearTimeout(current.timer);
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }

  function read(text) {
    if (!canSpeak || !text || capture.current || !visible()) return;
    stopReading();
    setMessage('');
    const current = {};
    playback.current = current;
    function done(error) {
      if (playback.current !== current) return;
      clearTimeout(current.timer);
      playback.current = null;
      setSpeaking(false);
      if (error) setMessage(playbackError);
    }
    try {
      const utterance = new SpeechSynthesisUtterance(spokenAnswer(text));
      const voice = chooseVoice(window.speechSynthesis.getVoices(), locale);
      if (voice) utterance.voice = voice;
      utterance.lang = locale;
      utterance.onend = () => done(false);
      utterance.onerror = () => done(true);
      current.utterance = utterance;
      current.timer = setTimeout(() => { done(true); window.speechSynthesis.cancel(); }, 90000);
      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch { done(true); }
  }

  function release(session, abort) {
    if (capture.current !== session) return;
    capture.current = null;
    clearTimeout(session.timer);
    if (abort) {
      try { session.recognition.abort(); } catch { /* Already stopped. */ }
    }
    setPhase('idle');
  }

  function cancel() {
    generation.current++;
    if (capture.current) release(capture.current, true);
    stopReading();
    setMessage('');
  }

  useEffect(() => {
    const check = () => { if (!visible()) cancel(); };
    const media = window.matchMedia('(max-width:800px)');
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pagehide', cancel);
    window.addEventListener('offline', cancel);
    window.addEventListener('kb:login', cancel);
    media.addEventListener?.('change', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pagehide', cancel);
      window.removeEventListener('offline', cancel);
      window.removeEventListener('kb:login', cancel);
      media.removeEventListener?.('change', check);
      cancel();
    };
  }, [active, navigation]);

  function toggleMic() {
    if (!canListen || !active || !visible()) return;
    const current = capture.current;
    if (current) {
      if (current.stopping) return;
      current.stopping = true;
      setPhase('finishing');
      clearTimeout(current.timer);
      current.timer = setTimeout(() => current.finish(true), 2500);
      try { current.recognition.stop(); } catch { current.finish(true); }
      return;
    }

    cancel();
    let recognition;
    try { recognition = new Recognition(); }
    catch { setMessage(speechError()); return; }
    const session = {recognition, draft:''};
    capture.current = session;
    // stop() can be followed by a final result before end. Ignore all late
    // events from cancelled sessions, especially after a manual edit.
    session.finish = (abort, error) => {
      if (capture.current !== session) return;
      release(session, abort);
      if (error || !session.draft) {
        setMessage(speechError(error || 'no-speech'));
        return;
      }
      setMessage(session.draft.length > 240 ? 'Trim your question to 240 characters before sending.' :
        'Review your question, then press Send.');
    };
    recognition.lang = locale;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = event => {
      if (capture.current !== session) return;
      const words = transcript(event.results);
      if (!words) return;
      session.draft = words;
      onTranscript(words);
    };
    recognition.onerror = event => session.finish(true, event.error || 'unknown');
    recognition.onend = () => session.finish(false);
    session.timer = setTimeout(() => session.finish(true), 30000);
    setPhase('listening');
    try { recognition.start(); } catch { session.finish(true, 'unknown'); }
  }

  function prepareAnswer() {
    cancel();
    const request = generation.current;
    return text => {
      if (autoRead && request === generation.current) read(text);
    };
  }

  return {canListen,canSpeak,locale,autoRead,message,speaking,stopReading,read,toggleMic,cancel,prepareAnswer,
    listening:phase === 'listening', finishing:phase === 'finishing',
    setLocale(value) { cancel(); setLocale(value); },
    setAutoRead(value) { stopReading(); generation.current++; setAutoRead(value); }
  };
}
