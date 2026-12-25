import React, { useId } from 'react';
import './voice.css';

function MicIcon({ active }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {active ? <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/> : <>
      <rect x="9" y="3" width="6" height="12" rx="3"/>
      <path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6"/>
    </>}
  </svg>;
}

function SpeakerIcon({ active }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 5 6 9H3v6h3l5 4V5Z"/>
    {active ? <rect x="15" y="8" width="7" height="8" rx="1" fill="currentColor" stroke="none"/> :
      <path d="M15 9a4 4 0 0 1 0 6M18 5a9 9 0 0 1 0 14"/>}
  </svg>;
}

export function VoiceControls({ voice, busy }) {
  const privacyId = useId();
  const { canListen, canSpeak, listening, finishing, speaking, locale, autoRead, message } = voice;
  const supported = canListen || canSpeak;

  return <section className="kb-voice" aria-label="Voice controls">
    {supported && <div className="kb-voice-toolbar">
      {canListen && <button type="button" className="kb-voice-mic" data-listening={listening}
        disabled={finishing || (busy && !listening)}
        aria-describedby={privacyId} onClick={() => voice.toggleMic()}>
        <MicIcon active={listening}/>
        <span>{listening ? 'Stop listening' : 'Start voice input'}</span>
        {listening && <span className="kb-voice-wave" aria-hidden="true">
          <i/><i/><i/><i/><i/>
        </span>}
      </button>}
      <select className="kb-voice-locale" aria-label="Voice language" value={locale}
        disabled={busy || listening || finishing || speaking}
        onChange={event => voice.setLocale(event.target.value)}>
        <option value="en-IN">English (India)</option>
        <option value="en-US">English (US)</option>
        <option value="en-GB">English (UK)</option>
      </select>
      {canSpeak && <label className="kb-voice-auto">
        <input type="checkbox" checked={autoRead} disabled={busy}
          onChange={event => voice.setAutoRead(event.target.checked)}/>
        <span>Auto-read answers</span>
      </label>}
    </div>}
    <div className="kb-voice-status" role="status" aria-atomic="true">
      {finishing ? <span>Finishing voice input…</span> :
        listening ? <span>Listening… Edit your question below.</span> :
        speaking ? <span>Reading answer aloud…</span> : null}
      {message && <span className="kb-voice-message">{message}</span>}
    </div>
    {!canListen && <p className="kb-voice-note">Voice input is unavailable in this browser. Type your question below.</p>}
    {!canSpeak && <p className="kb-voice-note">Read aloud is unavailable in this browser. Answers are shown as text.</p>}
    {canListen && <p className="kb-voice-note" id={privacyId}>Your browser may send audio to a speech service.</p>}
  </section>;
}

export function ReadAnswer({ voice, text }) {
  if (!voice.canSpeak) return null;

  return <button type="button" className="kb-voice-read" data-speaking={voice.speaking}
    disabled={!voice.speaking && (voice.listening || voice.finishing || !text?.trim())}
    onClick={() => voice.speaking ? voice.stopReading() : voice.read(text)}>
    <SpeakerIcon active={voice.speaking}/>
    <span>{voice.speaking ? 'Stop reading' : 'Read aloud'}</span>
  </button>;
}
