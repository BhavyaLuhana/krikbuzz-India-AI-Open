import test from 'node:test';
import assert from 'node:assert/strict';
import { transcript, chooseVoice, speechError, spokenAnswer } from '../web/src/voice.mjs';

test('transcript joins non-empty segments including interim results', () => {
  const results = [
    Object.assign([{ transcript: '  Hello ' }], { isFinal: true }),
    Object.assign([{ transcript: '   ' }], { isFinal: false }),
    Object.assign([{ transcript: 'world' }], { isFinal: false }),
  ];
  assert.equal(transcript(results), 'Hello world');
});

test('transcript handles an empty array-like result list', () => {
  assert.equal(transcript([]), '');
});

test('chooseVoice matches language case-insensitively and normalizes underscores', () => {
  const fallback = { lang: 'en-US' };
  const exact = { lang: 'FR_ca' };
  assert.equal(chooseVoice([fallback, exact], 'fr-CA'), exact);
});

test('chooseVoice prefers exact locale, then first English voice, then null', () => {
  const english = { lang: 'en-GB' };
  const exact = { lang: 'es-MX' };
  assert.equal(chooseVoice([english, exact], 'es-mx'), exact);
  assert.equal(chooseVoice([{ lang: 'fr-FR' }, english, { lang: 'en-US' }], 'de-DE'), english);
  assert.equal(chooseVoice([{ lang: 'fr-FR' }], 'de-DE'), null);
});

test('speechError returns a friendly message for recognized and unknown codes', () => {
  for (const code of ['not-allowed', 'audio-capture', 'no-speech', 'network', 'unknown-code']) {
    const message = speechError(code);
    assert.equal(typeof message, 'string');
    assert.ok(message.trim().length > 0);
  }
});


test('readout preserves recorded score and distinguishes cricket wickets', () => {
  assert.equal(spokenAnswer('Mumbai Waves are 45/3 after 2.5 overs.'),
    'Mumbai Waves are 45 for 3 after 2 point 5 overs.');
  assert.equal(spokenAnswer('Last 3 deliveries in order — W · 4 · 1.'),
    'Last 3 deliveries in order — wicket · 4 · 1.');
});

test('readout leaves refusals and decimal run rates unchanged', () => {
  for (const answer of ['I can’t answer that from the recorded deliveries in this innings.',
    'Current run rate: 12.30 runs per over.']) assert.equal(spokenAnswer(answer),answer);
});
