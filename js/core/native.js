// Ponte nativa Android (Capacitor): widgets da tela inicial, notificações com som personalizado,
// atalhos do app, barra de status e botão voltar. No PWA web todas as funções são no-ops seguros.
import * as store from './store.js';
import { position, projection, obligations, balances, cardInfo, dueAmount, lateBills, piggyInfo, cardClose, payRefAt } from './domain.js';
import { lateSnoozed } from './snooze.js';
import { today } from '../lib/clock.js';
import { money, addDays, addMonths, ymOf, relDay, fmtDay } from '../lib/util.js';

export const SOUND_OPTIONS = [
  ['cash_register', 'Caixa registradora (Cha-ching)'],
  ['coins', 'Moedas'],
  ['clear_bell', 'Sino nítido'],
  ['clean_tone', 'Toque limpo'],
  ['system', 'Padrão do celular'],
  ['silent', 'Silencioso'],
];

export const REMINDER_TIMES = [
  ['07:00', 7, 0],
  ['08:00', 8, 0],
  ['08:30', 8, 30],
  ['09:00', 9, 0],
  ['10:00', 10, 0],
  ['12:00', 12, 0],
  ['18:00', 18, 0],
  ['20:00', 20, 0],
];

const getCap = () => (typeof window !== 'undefined' ? window.Capacitor : null);
const getPlugin = () => {
  const cap = getCap();
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.PagoNative || null;
};

export const isNative = () => !!getPlugin();

export async function setNativeStatusBar(dark, color) {
  const p = getPlugin();
  if (!p) return;
  try {
    await p.setStatusBarTheme({ dark: !!dark, color });
  } catch {
    /* ignore */
  }
}

export async function nativeGoogleSignIn(serverClientId = '') {
  const p = getPlugin();
  if (!p) throw new Error('Login nativo indisponível fora do app Android.');
  return p.googleSignIn({ serverClientId: serverClientId || '' });
}

export async function nativeGoogleSignOut() {
  const p = getPlugin();
  if (!p) return;
  try {
    await p.googleSignOut();
  } catch {
    /* ignore */
  }
}

export async function checkNativeNotificationPermission() {
  const p = getPlugin();
  if (!p) return false;
  try {
    const r = await p.checkNotificationPermission();
    return !!r?.granted;
  } catch {
    return false;
  }
}

export async function requestNativeNotificationPermission() {
  const p = getPlugin();
  if (!p) return false;
  try {
    const r = await p.requestNotificationPermission();
    return !!r?.granted;
  } catch {
    return false;
  }
}

export async function previewNotificationSound(sound) {
  const p = getPlugin();
  if (!p) return;
  try {
    await p.previewSound({ sound });
  } catch {
    /* ignore */
  }
}

export async function sendTestNativeNotification(sound, maskValues) {
  const p = getPlugin();
  if (!p) return false;
  try {
    const r = await p.sendTestNotification({ sound, maskValues: !!maskValues });
    return !!r?.sent;
  } catch {
    return false;
  }
}

export async function triggerNativeReminderCheck() {
  const p = getPlugin();
  if (!p) return;
  try {
    await p.triggerReminderCheck();
  } catch {
    /* ignore */
  }
}

function deltaSummary(delta, isSaldo) {
  if (delta === 0) return { text: 'Sem variação', good: true, neutral: true };
  const dir = delta < 0 ? 'Caiu' : 'Subiu';
  const good = isSaldo ? delta > 0 : delta < 0;
  return { text: `${dir} ${money(Math.abs(delta))}`, good, neutral: false };
}

export function buildWidgetSnapshot() {
  const S = store.snapshot();
  const td = today();
  const ym = ymOf(td);
  const pos = position(S, td);
  const prev = position(S, addDays(td, -30));
  const pj = projection(S, td);
  const bal = balances(S, td);
  const heroMode = localStorage.getItem('pago.heroMode') === 'saldo' ? 'saldo' : 'divida';

  const debtDelta = deltaSummary(pos.debt - prev.debt, false);
  const liqDelta = deltaSummary(pos.liquid - prev.liquid, true);

  const late = lateBills(S, td);
  const lateTotal = late.reduce((a, x) => a + x.amount, 0);

  const upcomingRaw = obligations(S, addMonths(ym, -2), addMonths(ym, 1), td)
    .filter((o) => !o.paid && o.date <= addDays(td, 10))
    .slice(0, 6);

  const upcoming = upcomingRaw.map((o) => {
    const isLate = o.date < td;
    const rel = relDay(o.date, td);
    const dueLabel = isLate
      ? `Atrasado · ${rel}`
      : rel === 'hoje'
        ? 'Vence hoje'
        : `Vence ${rel}`;
    return {
      id: o.id,
      title: o.title,
      dueLabel,
      amountText: money(dueAmount(o)),
      isLate,
      dir: o.dir || 'out',
    };
  });

  const cards = S.card
    .filter((c) => c.kind === 'credito' && !c.archived)
    .map((c) => {
      const info = cardInfo(S, c, td, bal);
      const pct = c.limit ? Math.round(Math.min(100, (info.outstanding / c.limit) * 100)) : 0;
      const invAmt = info.current ? (info.current.remaining ?? info.current.amount ?? 0) : 0;
      return {
        id: c.id,
        name: c.name,
        invoiceText: money(invAmt),
        dueLabel: info.current?.due ? fmtDay(info.current.due) : '',
        usedText: money(info.outstanding),
        limitText: c.limit ? money(c.limit) : '',
        limitPct: pct,
        outstanding: info.outstanding,
      };
    })
    .sort((a, b) => b.outstanding - a.outstanding)
    .slice(0, 3);

  const cofrinhos = S.acct
    .filter((a) => a.kind === 'cofrinho' && !a.archived)
    .map((a) => {
      const info = piggyInfo(S, a, td, bal);
      return {
        id: a.id,
        name: a.name,
        balanceText: money(info.balance),
        goalText: money(info.goal),
        pct: Math.round(info.pct),
        done: !!info.done,
        daysWithout: info.daysWithout || 0,
      };
    });

  // Prioritize active (non-completed) cofrinho with highest progress
  const activeCof = cofrinhos.filter((c) => !c.done).sort((a, b) => b.pct - a.pct)[0] || cofrinhos[0] || null;

  return {
    heroMode,
    updatedAt: td,
    debtText: money(pos.debt),
    debtDeltaText: debtDelta.text,
    debtDeltaGood: debtDelta.good,
    debtDeltaNeutral: debtDelta.neutral,
    liquidText: money(pos.liquid),
    liquidDeltaText: liqDelta.text,
    liquidDeltaGood: liqDelta.good,
    liquidDeltaNeutral: liqDelta.neutral,
    netText: money(pos.net),
    netNeg: pos.net < 0,
    projEndText: money(pj.end),
    projEndNeg: pj.end < 0,
    vouchersText: money(pos.vouchers),
    cashText: money(pos.cash),
    lateCount: late.length,
    lateTotalText: money(lateTotal),
    upcoming,
    cards,
    cofrinho: activeCof,
  };
}

export function buildNativeReminders() {
  const S = store.snapshot();
  const td = today();
  const ym = ymOf(td);
  const horizon = addDays(td, 45);

  const list = obligations(S, addMonths(ym, -2), addMonths(ym, 2), td).filter((o) => !o.paid && o.date <= horizon);
  const lateKeys = list.filter((o) => o.kind === 'bill' && o.date < td).map((o) => o.id);
  const snoozed = lateKeys.length > 0 && lateSnoozed(lateKeys);

  const reminders = [];
  for (const o of list) {
    if (snoozed && o.kind === 'bill' && o.date < td) continue;
    const amt = dueAmount(o);
    reminders.push({
      id: o.id,
      kind: o.kind || 'bill',
      dir: o.dir || 'out',
      title: o.title,
      date: o.date,
      dayLabel: fmtDay(o.date),
      amountText: amt ? money(amt) : '',
      priority: o.priority || 'normal',
    });
  }

  // Also include upcoming credit card closing dates (next 45 days)
  for (const c of S.card) {
    if (c.kind !== 'credito' || c.archived) continue;
    const baseRef = payRefAt(c, td);
    for (const ref of [baseRef, addMonths(baseRef, 1)]) {
      const closeDate = cardClose(c, ref);
      if (closeDate >= td && closeDate <= horizon) {
        reminders.push({
          id: `close:${c.id}:${ref}`,
          kind: 'card_close',
          dir: 'out',
          title: `Fechamento ${c.name}`,
          date: closeDate,
          dayLabel: fmtDay(closeDate),
          amountText: '',
          priority: 'normal',
        });
      }
    }
  }

  reminders.sort((a, b) => a.date.localeCompare(b.date));
  return reminders;
}

export async function syncWidgets() {
  const p = getPlugin();
  if (!p) return;
  try {
    const snapshot = buildWidgetSnapshot();
    await p.syncSnapshot({ snapshot });
  } catch {
    /* ignore */
  }
}

export async function syncNativeNotifications(settings) {
  const p = getPlugin();
  if (!p) return;
  try {
    const reminders = buildNativeReminders();
    await p.scheduleNotifications({ settings, reminders });
  } catch {
    /* ignore */
  }
}

let bridgeStarted = false;
export function initNativeBridge({ onAction, onBack } = {}) {
  const p = getPlugin();
  if (!p || bridgeStarted) return;
  bridgeStarted = true;

  const dispatch = (action) => {
    if (action && typeof onAction === 'function') onAction(action);
  };

  try {
    p.addListener('pagoAction', (ev) => dispatch(ev?.action));
    p.consumePendingAction()
      .then((res) => {
        if (res?.action) setTimeout(() => dispatch(res.action), 120);
      })
      .catch(() => {});
  } catch {
    /* ignore */
  }

  const capApp = getCap()?.Plugins?.App;
  if (capApp?.addListener) {
    capApp.addListener('backButton', ({ canGoBack }) => {
      if (typeof onBack === 'function' && onBack()) return;
      if (canGoBack) history.back();
      else capApp.minimizeApp?.();
    });
    capApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        syncWidgets();
        p.consumePendingAction()
          .then((res) => {
            if (res?.action) dispatch(res.action);
          })
          .catch(() => {});
      }
    });
  }
}
