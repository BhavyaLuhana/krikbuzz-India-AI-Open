export function transcript(results) {
  return Array.from(results, result => result[0]?.transcript?.trim()).filter(Boolean).join(' ');
}

export function chooseVoice(voices, locale) {
  const normalize = tag => tag.replaceAll('_', '-').toLowerCase();
  return voices.find(v => normalize(v.lang) === normalize(locale)) ??
    voices.find(v => /^en(-|$)/.test(normalize(v.lang))) ?? null;
}

export function speechError(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed': return 'Microphone access blocked. Allow voice input in site settings or type your question.';
    case 'audio-capture': return 'Microphone unavailable. Check your input device or type your question.';
    case 'no-speech': return 'No speech detected. Try again or type your question.';
    case 'network': return 'Speech service network error. Check your connection or type your question.';
    case 'language-not-supported': return 'Try another English option or type your question.';
    default: return 'Voice input stopped. Try again or type your question.';
  }
}

// Pronounce the server's cricket notation without recomputing any figures.
export function spokenAnswer(text) {
  return text.replace(/\b(\d+)\/(\d+)\b/g, '$1 for $2')
    .replace(/\b(\d+)\.(\d) overs\b/g, '$1 point $2 overs')
    .replace(/\bW\b/g, 'wicket');
}
