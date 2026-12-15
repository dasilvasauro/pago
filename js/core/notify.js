// Lembretes de vencimento.
// - No app nativo Android (Capacitor): AlarmManager persistente em segundo plano, com canais
//   e sons selecionáveis (caixa registradora, moedas, sino, toque limpo, padrão ou silencioso),
//   botões de ação na notificação ("Pagar agora" / "Adiar 1h") e modo privacidade opcional.
// - No PWA web: notificação local ao abrir + Periodic Background Sync quando disponível.
import * as store from './store.js';
import { obligations } from './domain.js';
import { today } from '../lib/clock.js';
import { money, addDays, ymOf, addMonths } from '../lib/util.js';
import { lateSnoozed } from './snooze.js';
import {
  isNative,
  syncNativeNotifications,
  checkNativeNotificationPermission,
  requestNativeNotificationPermission,
  previewNotificationSound,
  sendTestNativeNotification,
  triggerNativeReminderCheck,
  SOUND_OPTIONS,
  REMINDER_TIMES,
} from './native.js';

export { SOUND_OPTIONS, REMINDER_TIMES };

const KEY = 'pago.notify';
const DEFAULT_TYPES = { due: true, late: true, cardClose: true, cardDue: true, plans: true, income: false };
const DEFAULTS = {
  on: false,
  lead: 1,
  hour: 8,
  minute: 30,
  sound: 'cash_register',
  maskValues: false,
  types: DEFAULT_TYPES,
};

export function settings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      ...DEFAULTS,
      ...raw,
      types: { ...DEFAULT_TYPES, ...(raw.types || {}) },
    };
  } catch {
    return { ...DEFAULTS, types: { ...DEFAULT_TYPES } };
  }
}

export function saveSettings(s) {
  const merged = {
    ...DEFAULTS,
    ...s,
    types: { ...DEFAULT_TYPES, ...(s?.types || {}) },
  };
  localStorage.setItem(KEY, JSON.stringify(merged));
  if (isNative()) syncNativeNotifications(merged).catch(() => {});
  return merged;
}

export const supported = () => isNative() || ('Notification' in window && 'serviceWorker' in navigator);

export async function hasPermission() {
  if (isNative()) return checkNativeNotificationPermission();
  return 'Notification' in window && Notification.permission === 'granted';
}

export async function enable() {
  if (!supported()) return false;
  if (isNative()) {
    const granted = await requestNativeNotificationPermission();
    const s = saveSettings({ ...settings(), on: granted });
    if (granted) await syncNativeNotifications(s);
    return granted;
  }
  const p = await Notification.requestPermission();
  const s = settings();
  s.on = p === 'granted';
  saveSettings(s);
  if (s.on) await registerPeriodic();
  return s.on;
}

export const previewSound = (sound) => previewNotificationSound(sound);
export const sendTest = () => {
  const s = settings();
  return sendTestNativeNotification(s.sound, s.maskValues);
};

async function registerPeriodic() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if (!('periodicSync' in reg)) return false;
    const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (st.state !== 'granted') return false;
    await reg.periodicSync.register('pago-reminders', { minInterval: 6 * 3600 * 1000 });
    return true;
  } catch {
    return false;
  }
}

function upcoming(lead) {
  const S = store.snapshot();
  const td = today();
  const ym = ymOf(td);
  return obligations(S, addMonths(ym, -1), addMonths(ym, 1), td).filter((o) => !o.paid && o.date <= addDays(td, lead));
}

// Agenda mínima para o service worker (web) + agenda completa para o AlarmManager (Android nativo).
export async function writeSchedule(idb) {
  const s = settings();
  if (isNative()) {
    await syncNativeNotifications(s);
    return;
  }
  const S = store.snapshot();
  const td = today();
  const ym = ymOf(td);
  const counts = new Map();
  for (const o of obligations(S, ym, addMonths(ym, 2), td)) if (!o.paid && o.dir === 'out') counts.set(o.date, (counts.get(o.date) || 0) + 1);
  await idb.put('meta', [...counts].map(([d, n]) => ({ d, n })), 'reminders');
  await idb.put('meta', s.lead, 'reminderLead');
}

export async function check() {
  const s = settings();
  if (!s.on || !supported()) return;
  if (isNative()) {
    await syncNativeNotifications(s);
    await triggerNativeReminderCheck();
    return;
  }
  if (Notification.permission !== 'granted') return;
  const td = today();
  const seen = JSON.parse(localStorage.getItem(KEY + '.seen') || '{}');
  let list = upcoming(s.lead).filter((o) => seen[o.id] !== td);
  // "Não consigo pagar agora" também silencia as notificações das contas atrasadas.
  const lateKeys = list.filter((o) => o.kind === 'bill' && o.date < td).map((o) => o.id);
  if (lateKeys.length && lateSnoozed(lateKeys)) list = list.filter((o) => !lateKeys.includes(o.id));
  if (!list.length) return;
  const reg = await navigator.serviceWorker.ready;
  const late = list.filter((o) => o.date < td);
  const now = list.filter((o) => o.date === td);
  const soon = list.filter((o) => o.date > td);
  const lines = [];
  if (late.length) lines.push(`Atrasado: ${late.map((o) => o.title).join(', ')}`);
  if (now.length) lines.push(`Hoje: ${now.map((o) => `${o.title} ${money(o.kind === 'invoice' ? o.remaining : o.amount)}`).join(', ')}`);
  if (soon.length) lines.push(`Em breve: ${soon.map((o) => o.title).join(', ')}`);
  await reg.showNotification('Pago', { body: lines.join('\n'), tag: 'pago-due', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png' });
  for (const o of list) seen[o.id] = td;
  localStorage.setItem(KEY + '.seen', JSON.stringify(seen));
}
