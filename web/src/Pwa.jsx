import React, { useEffect, useState } from 'react';
import { readCard, saveCard } from './offline.mjs';

export function useOfflineCard(match) {
  const [saved, setSaved] = useState(() => readCard());
  const [available, setAvailable] = useState(false);
  const [failed, setFailed] = useState(false);
  const [workerFailed, setWorkerFailed] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', {updateViaCache:'none'})
      .then(() => navigator.serviceWorker.ready)
      .then(() => setAvailable(true))
      .catch(() => setWorkerFailed(true));
  }, []);
  useEffect(() => {
    if (match.status !== 'live' || match.history !== 'ready' || !match.balls.length) return;
    const next = saveCard(match);
    setFailed(!next);
    if (next) setSaved(next);
  }, [match]);

  // A disk snapshot is for display only. Never seed the live cursor from an old game.
  const fallback = !match.score && saved;
  const offline = match.status === 'offline' || match.status === 'error' || !!fallback;
  return {
    ...match,
    ...(fallback ? {score:saved.score, seq:saved.seq, balls:saved.balls, history:'ready'} : {}),
    offline, savedAt: saved && (fallback || saved.seq === match.seq) ? saved.savedAt : null,
    ready: !!(available && saved && saved.seq === match.seq && !failed), failed: failed || workerFailed
  };
}

export function InstallApp() {
  const [prompt, setPrompt] = useState(null);
  useEffect(() => {
    const offer = event => { event.preventDefault(); setPrompt(event); };
    const clear = () => setPrompt(null);
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', clear);
    return () => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', clear);
    };
  }, []);
  if (!prompt) return null;
  return <button className="install-app" onClick={async () => {
    setPrompt(null);
    try { await prompt.prompt(); } catch { /* Browser menu remains available. */ }
  }}>Install Krikbuzz</button>;
}
