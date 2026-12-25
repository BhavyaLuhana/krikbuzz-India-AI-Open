import React, { useEffect, useId, useRef, useState } from 'react';
import './wicket-alerts.css';

const API = '/api/push';
const WORKER_TIMEOUT = 6000;

async function request(path, { subscription, token } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(API + path, {
      method: subscription ? 'POST' : 'GET',
      headers: {
        ...(subscription ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      ...(subscription ? { body: JSON.stringify(subscription.toJSON()) } : {}),
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.status === 401 && token) {
      window.dispatchEvent(new Event('kb:login'));
      throw new Error('Sign in again to enable alerts.');
    }
    if (response.status === 409) throw new Error('Device alert limit or subscription conflict. Remove this device and try again.');
    if (response.status === 409) throw new Error('Check your other devices. Each fan can use up to five devices.');
    if (!response.ok) throw new Error('Wicket alerts are unavailable. Try again shortly.');
    return await response.json();
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) {
      throw new Error('Could not reach wicket alerts. Check your connection and retry.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function getPublicKey() {
  const { publicKey } = await request('/config');
  if (publicKey !== null && (typeof publicKey !== 'string' || !publicKey)) {
    throw new Error('Wicket alerts configuration is unavailable.');
  }
  return publicKey;
}

function readExpiry(data) {
  if (data.expiresAt === null) return null;
  if (typeof data.expiresAt !== 'string' || !Number.isFinite(Date.parse(data.expiresAt))) {
    throw new Error('Could not confirm the alert expiry. Try again.');
  }
  return Date.parse(data.expiresAt);
}

function supportMessage() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || window.matchMedia?.('(display-mode: standalone)')?.matches;
  if (ios && !installed) return 'On iPhone or iPad, add Krikbuzz to your Home Screen to enable alerts.';
  if (!window.isSecureContext || !('serviceWorker' in navigator) ||
      !('PushManager' in window) || !('Notification' in window)) {
    return 'Push alerts are unavailable in this browser or browsing mode.';
  }
  if (Notification.permission === 'denied') {
    return 'Notifications are blocked. Allow them in your browser or device settings.';
  }
  return '';
}

async function activeWorker() {
  // The app registers its worker independently. ready may never resolve if
  // registration fails or there is no active worker (for example in dev).
  let timeout;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Alerts need an active app worker. Reload or try again.')), WORKER_TIMEOUT);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function checkWorker(registration) {
  const {port1, port2} = new MessageChannel();
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(
        'Close all Krikbuzz tabs and the installed app, then reopen to update alerts.'
      )), 2500);
      port1.onmessage = event => { if (event.data === 'ready') resolve(); };
      registration.active?.postMessage('wicket-support', [port2]);
    });
  } finally {
    clearTimeout(timer);
    port1.close();
  }
}

function decodeKey(key) {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), c => c.charCodeAt(0));
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error('Wicket alerts configuration is invalid.');
  return bytes;
}

function matchesKey(subscription, key) {
  const current = new Uint8Array(subscription.options?.applicationServerKey || []);
  return current.length === key.length && current.every((byte, index) => byte === key[index]);
}

async function removeSubscription(subscription, onServerRemoved) {
  // Keep the browser subscription available for retry until the server
  // confirms removal using its exact subscription JSON.
  await request('/unsubscribe', { subscription });
  onServerRemoved();
  await subscription.unsubscribe();
}

function describeError(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return supportMessage() || 'The browser blocked notifications. Check your device settings and try again.';
  }
  if (error.name === 'InvalidStateError' || error.name === 'NotSupportedError') {
    return 'The browser could not update this subscription. Reload and try again.';
  }
  return error.message || 'Could not update wicket alerts. Try again.';
}

export function WicketAlerts({ token }) {
  const descriptionId = useId();
  const [publicKey, setPublicKey] = useState(undefined);
  const [subscription, setSubscription] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  const [statusKnown, setStatusKnown] = useState(true);
  const [busy, setBusy] = useState('Checking…');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const [blocked, setBlocked] = useState(supportMessage);
  const actionPending = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function sync() {
      const config = getPublicKey().then(key => {
        if (!cancelled) setPublicKey(key);
      }).catch(failure => {
        if (!cancelled) setError(describeError(failure));
      });
      try {
        // Even with denied permission, an existing subscription must remain
        // removable. Reading it does not prompt or create a subscription.
        if ('serviceWorker' in navigator && 'PushManager' in window) {
          const registration = await activeWorker();
          const existing = await registration.pushManager.getSubscription();
          if (cancelled) return;
          setSubscription(existing);
          if (existing) {
            setStatusKnown(false);
            const expiry = readExpiry(await request('/status', { subscription: existing }));
            if (!cancelled) {
              setExpiresAt(expiry);
              setStatusKnown(true);
            }
          }
        }
      } catch (failure) {
        if (!cancelled) setError(describeError(failure));
      } finally {
        await config;
        if (!cancelled) {
          setNow(Date.now());
          setBusy('');
        }
      }
    }
    sync();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const update = () => {
      setNow(Date.now());
      setBlocked(supportMessage());
    };
    const timer = expiresAt > Date.now() ? setTimeout(update, expiresAt - Date.now()) : undefined;
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [expiresAt]);

  const active = expiresAt !== null && expiresAt > now;
  const unknown = !!subscription && !statusKnown;
  const checked = active;
  const expiryTime = active ? new Date(expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';

  async function disable(existing = subscription) {
    if (!existing || actionPending.current) return;
    actionPending.current = true;
    setBusy('Turning off…');
    setError('');
    try {
      await removeSubscription(existing, () => {
        setExpiresAt(null);
        setStatusKnown(true);
      });
      setSubscription(null);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      actionPending.current = false;
      setBusy('');
    }
  }

  async function enable() {
    if (actionPending.current) return;
    if (!token) {
      window.dispatchEvent(new Event('kb:login'));
      return;
    }
    const restriction = supportMessage();
    setBlocked(restriction);
    if (restriction) return;

    actionPending.current = true;
    setBusy('Turning on…');
    setError('');
    try {
      // Request permission directly in the click handler, before any await
      // for networking or the worker (required by gesture-gated browsers).
      if (publicKey && Notification.permission === 'default') {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setBlocked(supportMessage());
          throw new Error('Notification permission was not granted.');
        }
      }
      const configuredKey = await getPublicKey();
      setPublicKey(configuredKey);
      if (!configuredKey) return;
      if (Notification.permission !== 'granted') {
        // Config was previously unavailable. A fresh click supplies the
        // gesture for the permission prompt now that it is confirmed.
        setError('Alerts are available. Tap the switch again to allow notifications.');
        return;
      }
      const key = decodeKey(configuredKey);
      const registration = await activeWorker();
      await checkWorker(registration);
      let existing = await registration.pushManager.getSubscription();
      setSubscription(existing);
      if (existing && !matchesKey(existing, key)) {
        await removeSubscription(existing, () => {
          setExpiresAt(null);
          setStatusKnown(true);
        });
        existing = null;
        setSubscription(null);
      }
      if (!existing) {
        existing = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        });
      }
      setSubscription(existing);
      setStatusKnown(false);
      const expiry = readExpiry(await request('/subscribe', { subscription: existing, token }));
      if (expiry === null || expiry <= Date.now()) throw new Error('Could not confirm an active alert window. Try again.');
      setNow(Date.now());
      setExpiresAt(expiry);
      setStatusKnown(true);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      actionPending.current = false;
      setBusy('');
    }
  }

  let description = active ? 'On until ' + expiryTime + ' (local time)' :
    unknown ? 'Alert status could not be confirmed.' :
    subscription ? 'Alerts are off. Switch on for another 15 minutes.' :
    (token ? 'Get a notification for every wicket for 15 minutes.' : 'Sign in to get wicket notifications for 15 minutes.');
  if (!checked && !unknown && publicKey === null) description = 'Wicket alerts are currently unavailable.';
  if (blocked && !checked && !unknown) description = blocked;

  return <section className="kb-wicket-alerts" aria-label="Wicket alerts">
    <span className="kb-wicket-alerts__icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
        <path d="m19 3 2 2M5 3 3 5"/>
      </svg>
    </span>
    <div className="kb-wicket-alerts__copy">
      <h2>Wicket alerts</h2>
      <p id={descriptionId} role="status">{busy || description}</p>
      {error && <p className="kb-wicket-alerts__error" role="alert">{error}</p>}
    </div>
    <div className="kb-wicket-alerts__actions">
      {subscription && !checked && <button type="button" className="kb-wicket-alerts__remove" disabled={!!busy} onClick={() => disable()}>Remove device</button>}
      <button type="button" role="switch" aria-checked={checked} aria-label="Wicket alerts"
        aria-describedby={descriptionId} disabled={!!busy || (!checked && (!!blocked || publicKey === null))}
        className="kb-wicket-alerts__switch" onClick={() => checked ? disable() : enable()}>
        <span className="kb-wicket-alerts__track" aria-hidden="true"><span/></span>
        <span aria-hidden="true">{checked ? 'On' : 'Off'}</span>
      </button>
    </div>
  </section>;
}
