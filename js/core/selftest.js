// Framework interno de testes e roteiros de simulação do Pago.
// Roda 100% puro em memória (no app, no navegador e no Node/GitHub Actions) para validar
// a lógica financeira do domain.js: dívida, cheque especial, cartões/faturas/parcelas,
// dias sem registrar, retorno com resumo, renegociação/acordos, cofrinhos e sugestão.
import {
  position,
  balances,
  cardInfo,
  cardInvoices,
  obligations,
  lateBills,
  monthStats,
  projection,
  periodSummary,
  piggyInfo,
  paymentPlan,
  dueAmount,
  occId,
} from './domain.js';
import { addDays, addMonths, ymOf, money, splitParts } from '../lib/util.js';

const TYPES = ['inst', 'acct', 'card', 'cat', 'tx', 'bill', 'plan', 'member', 'archive', 'occ', 'cinv'];

/* ---------- Mundo simulado em memória (fiel ao store.snapshot()) ---------- */
export class ScenarioWorld {
  constructor(startDate = '2026-03-01') {
    this.date = startDate;
    this.seq = 1;
    this.recs = new Map();
    this.log = [];
  }

  nextId(prefix) {
    return `${prefix}_${this.seq++}`;
  }

  save(type, data, id = null) {
    const rid = id || this.nextId(type);
    this.recs.set(rid, { id: rid, type, data: { ...data }, ca: this.seq });
    return rid;
  }

  remove(id) {
    this.recs.delete(id);
  }

  addInst(data) {
    return this.save('inst', data);
  }
  addAcct(data) {
    return this.save('acct', { openingDate: this.date, ...data });
  }
  addCard(data) {
    return this.save('card', { openingDate: this.date, ...data });
  }
  addCat(data) {
    return this.save('cat', data);
  }
  addBill(data) {
    return this.save('bill', { startMonth: ymOf(this.date), active: true, ...data });
  }
  addPlan(data) {
    return this.save('plan', { openingDate: this.date, paidBefore: 0, ...data });
  }
  addOcc(billId, month, data) {
    return this.save('occ', { billId, month, ...data }, occId(billId, month));
  }
  addTx(data) {
    return this.save('tx', { date: this.date, ...data });
  }

  snapshot() {
    const S = Object.fromEntries(TYPES.map((t) => [t, []]));
    const byId = new Map();
    for (const r of this.recs.values()) {
      if (!S[r.type]) continue;
      const v = { id: r.id, ...r.data, _ca: r.ca };
      S[r.type].push(v);
      byId.set(v.id, v);
    }
    S.tx.sort((a, b) => (a.date === b.date ? a._ca - b._ca : a.date < b.date ? -1 : 1));
    const inv = {};
    for (const r of S.cinv) (inv[r.cardId] ||= {})[r.ref] = r;
    for (const c of S.card) c._inv = inv[c.id] || null;
    S.byId = byId;
    return S;
  }

  pos(d = this.date) {
    return position(this.snapshot(), d);
  }

  bal(d = this.date) {
    return balances(this.snapshot(), d);
  }

  obs(fromYM = addMonths(ymOf(this.date), -2), toYM = addMonths(ymOf(this.date), 1)) {
    return obligations(this.snapshot(), fromYM, toYM, this.date);
  }

  pay(obligationId, { from, amount } = {}) {
    const o = this.obs().find((x) => x.id === obligationId);
    if (!o) throw new Error(`Compromisso não encontrado para pagamento: ${obligationId}`);
    const val = amount ?? dueAmount(o);
    if (o.kind === 'invoice') {
      return this.addTx({
        type: 'transf',
        amount: val,
        date: this.date,
        desc: `Pagamento ${o.title.toLowerCase()}`,
        from: from || { k: 'a', id: this.snapshot().acct[0].id },
        to: { k: 'c', id: o.src.id },
      });
    }
    const isIn = o.dir === 'in';
    const ref = from || o.ref;
    const tx = {
      type: isIn ? 'entrada' : 'saida',
      amount: val,
      date: this.date,
      desc: o.title,
      categoryId: o.categoryId || '',
      ob: o.parts.map((p) => p.key),
    };
    if (isIn) tx.to = ref;
    else tx.from = ref;
    return this.addTx(tx);
  }

  advance(days, onDay = null) {
    for (let i = 0; i < days; i++) {
      this.date = addDays(this.date, 1);
      if (onDay) onDay(this.date, i + 1);
      checkInvariants(this.snapshot(), this.date);
    }
  }

  skipDays(days) {
    this.log.push(`Pulou ${days} dias sem abrir o app (${this.date} → ${addDays(this.date, days)})`);
    this.advance(days);
  }
}

/* ---------- Utilitários de asserção ---------- */
function createCtx() {
  const checks = [];
  const pass = (label) => checks.push({ ok: true, label });
  const fail = (label, detail) => {
    checks.push({ ok: false, label, detail });
    throw new Error(`${label}${detail ? ` — ${detail}` : ''}`);
  };
  return {
    checks,
    assert(cond, label, detail = '') {
      if (cond) pass(label);
      else fail(label, detail);
    },
    eq(actual, expected, label) {
      if (actual === expected) pass(label);
      else fail(label, `esperado ${expected}, obtido ${actual}`);
    },
    moneyEq(actual, expected, label) {
      if (actual === expected) pass(`${label} (${money(actual)})`);
      else fail(label, `esperado ${money(expected)}, obtido ${money(actual)}`);
    },
  };
}

function checkInvariants(S, date) {
  const p = position(S, date);
  const fields = ['overdraft', 'cards', 'plans', 'other', 'late', 'liquid', 'bank', 'cash', 'invested', 'savings', 'vouchers', 'debt', 'assets', 'net'];
  for (const k of fields) {
    if (!Number.isFinite(p[k])) throw new Error(`Invariante quebrada em ${date}: ${k} = ${p[k]}`);
  }
  if (p.debt !== p.overdraft + p.cards + p.plans + p.other + p.late) {
    throw new Error(`Soma da dívida inconsistente em ${date}`);
  }
  if (p.net !== p.assets - p.debt) {
    throw new Error(`Patrimônio líquido inconsistente em ${date}: ${p.net} !== ${p.assets} - ${p.debt}`);
  }
  if (p.liquid !== p.bank + p.cash) {
    throw new Error(`Saldo líquido !== bancos + dinheiro em ${date}`);
  }
}

/* ---------- 7 Roteiros Automatizados Completos ---------- */
export const SCENARIOS = [
  {
    id: 'salary-overdraft-2x',
    name: '1. Salário 2x/mês abatendo cheque especial',
    desc: 'Conta inicia negativa (-R$ 1.200). Vale dia 15 abate cheque especial automaticamente e 2ª parcela dia 30 soma no saldo positivo.',
    run(t) {
      const w = new ScenarioWorld('2026-03-01');
      const bank = w.addInst({ name: 'Banco Teste', color: '#7C8CFF' });
      const cc = w.addAcct({ kind: 'corrente', name: 'Conta Principal', institutionId: bank, opening: -120000, overdraftLimit: 200000 });
      const b1 = w.addBill({ dir: 'in', name: 'Salário (vale)', amount: 180000, day: 15, source: { k: 'a', id: cc } });
      const b2 = w.addBill({ dir: 'in', name: 'Salário (2ª parcela)', amount: 270000, day: 30, source: { k: 'a', id: cc } });

      let p = w.pos();
      t.moneyEq(p.overdraft, 120000, 'Cheque especial inicial');
      t.moneyEq(p.liquid, 0, 'Saldo líquido inicial zerado');
      t.moneyEq(p.debt, 120000, 'Dívida total inicial');

      // Dia 15: recebe vale de R$ 1.800 -> abate R$ 1.200 e sobra R$ 600
      w.advance(14);
      w.pay(`b:${b1}:2026-03`, { from: { k: 'a', id: cc } });
      p = w.pos();
      t.moneyEq(p.overdraft, 0, 'Cheque especial zerado após vale');
      t.moneyEq(p.liquid, 60000, 'Sobra positiva após quitar cheque especial');
      t.moneyEq(p.debt, 0, 'Dívida zerada');

      // Dia 30: recebe 2ª parcela de R$ 2.700
      w.advance(15);
      w.pay(`b:${b2}:2026-03`, { from: { k: 'a', id: cc } });
      p = w.pos();
      t.moneyEq(p.liquid, 330000, 'Saldo total após 2ª parcela');
      t.moneyEq(p.net, 330000, 'Patrimônio líquido final');
    },
  },

  {
    id: 'credit-card-lifecycle',
    name: '2. Cartão: fechamento, parcelamento 6x e pagamento parcial',
    desc: 'Valida corte por dia de fechamento, divisão exata de parcelas (splitParts), saldo parcial carregado para o mês seguinte e não-duplicação de gasto.',
    run(t) {
      const w = new ScenarioWorld('2026-03-01');
      const bank = w.addInst({ name: 'Banco Card', color: '#5FE3B5' });
      const cc = w.addAcct({ kind: 'corrente', name: 'Conta', institutionId: bank, opening: 300000 });
      const card = w.addCard({ kind: 'credito', name: 'Roxinho', institutionId: bank, limit: 500000, closingDay: 10, dueDay: 17, openInv: 0, openRest: 0 });

      // Compra dia 05 (antes do fechamento dia 10): R$ 500,00 -> fatura ref 2026-03 (vence 17/03)
      w.date = '2026-03-05';
      w.addTx({ type: 'saida', amount: 50000, from: { k: 'c', id: card }, desc: 'Mercado' });

      // Compra dia 10 (NO dia do fechamento): R$ 100,00 em 6x -> entra na próxima fatura (ref 2026-04 .. 2026-09)
      w.date = '2026-03-10';
      w.addTx({ type: 'saida', amount: 10000, installments: 6, from: { k: 'c', id: card }, desc: 'Fone 6x' });

      const parts = splitParts(10000, 6);
      t.eq(parts.reduce((a, b) => a + b, 0), 10000, 'Soma das 6 parcelas preserva 100% dos centavos');

      let S = w.snapshot();
      let invs = cardInvoices(S, S.byId.get(card), '2026-03-12');
      const marInv = invs.find((x) => x.ref === '2026-03');
      const aprInv = invs.find((x) => x.ref === '2026-04');
      t.moneyEq(marInv.amount, 50000, 'Fatura de março contém só compra antes do fechamento');
      t.moneyEq(aprInv.amount, parts[0], 'Fatura de abril recebe 1ª parcela da compra no fechamento');
      t.moneyEq(w.pos('2026-03-12').cards, 60000, 'Dívida do cartão inclui todas as parcelas futuras');

      // Dia 17: paga apenas R$ 300,00 dos R$ 500,00 da fatura de março
      w.date = '2026-03-17';
      w.pay(`i:${card}:2026-03`, { from: { k: 'a', id: cc }, amount: 30000 });

      // Dia 20: fatura de março venceu paga em parte -> restante R$ 200,00 passa para abril!
      S = w.snapshot();
      invs = cardInvoices(S, S.byId.get(card), '2026-03-20');
      const aprAfter = invs.find((x) => x.ref === '2026-04');
      t.moneyEq(aprAfter.amount, parts[0] + 20000, 'Restante da fatura paga em parte carrega para o mês seguinte');

      // Pagar fatura NÃO conta como gasto mensal duplicado
      const ms = monthStats(S, '2026-03');
      t.moneyEq(ms.expense, 60000, 'Pagamento de fatura não duplica saídas do mês');
      t.moneyEq(w.pos('2026-03-20').cards, 30000, 'Dívida do cartão caiu exatamente R$ 300,00');
    },
  },

  {
    id: 'skipped-12-days-return',
    name: '3. Ausência de 12 dias sem registrar e retorno com Resumo',
    desc: 'Usuário fica 12 dias sem abrir o app. Contas vencem no período, viram atrasadas, sobem a dívida e aparecem no Resumo ao voltar.',
    run(t) {
      const w = new ScenarioWorld('2026-04-01');
      const cc = w.addAcct({ kind: 'corrente', name: 'Conta', opening: 150000 });
      const bLuz = w.addBill({ dir: 'out', name: 'Luz', amount: 22000, day: 5, priority: 'essencial', source: { k: 'a', id: cc } });
      const bNet = w.addBill({ dir: 'out', name: 'Internet', amount: 11000, day: 10, priority: 'importante', source: { k: 'a', id: cc } });

      t.moneyEq(w.pos('2026-04-01').debt, 0, 'Sem dívidas no dia 01/04');

      // Usuário some do dia 01/04 até o dia 13/04 (12 dias sem abrir nem lançar nada!)
      w.skipDays(12);
      t.eq(w.date, '2026-04-13', 'Data ao retornar após 12 dias');

      const S = w.snapshot();
      const late = lateBills(S, w.date);
      t.eq(late.length, 2, '2 contas ficaram em atraso durante a ausência');
      t.moneyEq(w.pos().late, 33000, 'Total em atraso entrou na dívida');
      t.moneyEq(w.pos().debt, 33000, 'Dívida total reflete contas atrasadas');

      // Resumo de retorno (como summary.js chama: de lastSeen até ontem)
      const sum = periodSummary(S, '2026-04-01', '2026-04-12', w.date);
      t.eq(sum.days, 12, 'Resumo cobre exatamente 12 dias');
      t.eq(sum.daysWithout, 12, 'Resumo contabiliza 12 dias sem registro');
      t.eq(sum.count, 0, 'Zero lançamentos registrados na ausência');
      t.moneyEq(sum.after.debt - sum.before.debt, 33000, 'Variação da dívida no resumo bate com contas vencidas');
      t.eq(sum.obs.filter((o) => !o.paid).length, 2, 'Pendências do período listadas para resolver');

      // Ao voltar no dia 13, paga a Luz -> dívida cai R$ 220,00 imediatamente
      w.pay(`b:${bLuz}:2026-04`, { from: { k: 'a', id: cc } });
      t.eq(lateBills(w.snapshot(), w.date).length, 1, 'Resta apenas 1 conta atrasada após pagar Luz');
      t.moneyEq(w.pos().debt, 11000, 'Dívida caiu imediatamente após pagamento');
      t.moneyEq(w.pos().liquid, 128000, 'Saldo da conta debitou a Luz');
      void bNet;
    },
  },

  {
    id: 'renegotiation-and-undo',
    name: '4. Renegociação de dívidas (Acordo + reversão ao excluir)',
    desc: 'Transforma cheque especial + conta atrasada em um acordo com entrada e parcelas, zera originais e testa desfazer o acordo.',
    run(t) {
      const w = new ScenarioWorld('2026-03-01');
      const bank = w.addInst({ name: 'Banco Sul', color: '#F2716B' });
      const cc = w.addAcct({ kind: 'corrente', name: 'Conta Sul', institutionId: bank, opening: -80000, overdraftLimit: 100000 });
      const bAgua = w.addBill({ dir: 'out', name: 'Água', amount: 15000, day: 5, source: { k: 'a', id: cc } });

      w.date = '2026-03-20';
      t.moneyEq(w.pos().debt, 95000, 'Dívida antes do acordo (R$ 800 cheque + R$ 150 atrasada)');

      // Cria acordo: cobre água atrasada + zera cheque especial via ajuste vinculado, em entrada R$ 200 + 5x R$ 180 (= R$ 1.100)
      const planId = w.addPlan({
        name: 'Acordo Geral',
        kind: 'acordo',
        institutionId: bank,
        amount: 18000,
        n: 5,
        day: 25,
        down: 20000,
        downDate: '2026-03-22',
        startMonth: '2026-04',
        covers: [`b:${bAgua}:2026-03`],
      });
      const adjId = w.addTx({ type: 'ajuste', amount: 80000, date: '2026-03-20', to: { k: 'a', id: cc }, desc: 'Renegociação Acordo Geral', planId });

      t.eq(lateBills(w.snapshot(), '2026-03-20').length, 0, 'Conta atrasada coberta pelo acordo sai de atrasadas');
      t.moneyEq(w.pos('2026-03-20').overdraft, 0, 'Cheque especial zerado pelo ajuste do acordo');
      t.moneyEq(w.pos('2026-03-20').plans, 110000, 'Dívida de acordos = entrada + 5 parcelas');
      t.moneyEq(w.pos('2026-03-20').debt, 110000, 'Dívida total reflete exclusivamente o acordo');

      // Desfaz o acordo (remove plano + ajuste) -> volta ao estado exato original!
      w.remove(planId);
      w.remove(adjId);
      t.eq(lateBills(w.snapshot(), '2026-03-20').length, 1, 'Conta atrasada volta ao excluir o acordo');
      t.moneyEq(w.pos('2026-03-20').debt, 95000, 'Dívida total restaurada exatamente para R$ 950,00');
    },
  },

  {
    id: 'cofrinho-vouchers-invariants',
    name: '5. Cofrinhos, Vouchers e invariante universal de patrimônio',
    desc: 'Depósito em cofrinho não infla gasto mensal, rendimento não conta como depósito e patrimônio líquido se mantém exato.',
    run(t) {
      const w = new ScenarioWorld('2026-05-01');
      const bank = w.addInst({ name: 'Digital', color: '#5FE3B5' });
      const cc = w.addAcct({ kind: 'corrente', name: 'Conta', institutionId: bank, opening: 200000 });
      const va = w.addAcct({ kind: 'voucher', name: 'VA', voucherKind: 'alimentacao', opening: 30000 });
      const cof = w.addAcct({ kind: 'cofrinho', name: 'Viagem', institutionId: bank, goal: 100000, opening: 20000 });

      // Dia 05: guarda R$ 300 no cofrinho (transferência)
      w.date = '2026-05-05';
      w.addTx({ type: 'transf', amount: 30000, from: { k: 'a', id: cc }, to: { k: 'a', id: cof }, desc: 'Guardar Viagem' });

      let S = w.snapshot();
      let info = piggyInfo(S, S.byId.get(cof), '2026-05-05');
      t.moneyEq(info.balance, 50000, 'Saldo do cofrinho atualizado para R$ 500,00');
      t.eq(Math.round(info.pct), 50, 'Progresso da meta em 50%');
      t.eq(info.daysWithout, 0, 'Dias sem depósito zerado no dia do depósito');
      t.moneyEq(monthStats(S, '2026-05').expense, 0, 'Guardar no cofrinho não conta como gasto');

      // Dia 15: rendimento de R$ 15 via ajuste (NÃO conta como depósito -> 10 dias sem depositar)
      w.date = '2026-05-15';
      w.addTx({ type: 'ajuste', amount: 1500, to: { k: 'a', id: cof }, desc: 'Rendimento' });
      S = w.snapshot();
      info = piggyInfo(S, S.byId.get(cof), '2026-05-15');
      t.moneyEq(info.balance, 51500, 'Rendimento somado ao saldo do cofrinho');
      t.eq(info.daysWithout, 10, 'Rendimento não zera dias sem depósito (mantém 10 dias)');

      // Recarga VA de R$ 600
      w.addTx({ type: 'entrada', amount: 60000, to: { k: 'a', id: va }, desc: 'Recarga VA' });
      const p = w.pos('2026-05-15');
      t.moneyEq(p.vouchers, 90000, 'Saldo de vouchers após recarga');
      t.moneyEq(p.liquid, 170000, 'Saldo líquido não mistura cofrinho nem voucher');
      t.moneyEq(p.net, 170000 + 51500 + 90000, 'Patrimônio líquido soma conta + cofrinho + vouchers');
    },
  },

  {
    id: 'payment-suggestion-priority',
    name: '6. Sugestão de pagamento sob saldo curto e prioridades',
    desc: 'Prioriza serviço essencial com risco de corte (>15 dias atraso), acordo e fatura parcial antes de conta normal.',
    run(t) {
      const w = new ScenarioWorld('2026-04-01');
      const bank = w.addInst({ name: 'Banco X', color: '#7C8CFF' });
      const cc = w.addAcct({ kind: 'corrente', name: 'Conta', institutionId: bank, opening: 160000 });
      const card = w.addCard({ kind: 'credito', name: 'Cartão', institutionId: bank, limit: 300000, closingDay: 15, dueDay: 22, openInv: 80000 });

      // Luz essencial vencida dia 02 (18 dias de atraso em 20/04 -> risco de corte!)
      w.addBill({ dir: 'out', name: 'Luz', amount: 30000, day: 2, priority: 'essencial', source: { k: 'a', id: cc } });
      // Streaming normal vencendo dia 21
      w.addBill({ dir: 'out', name: 'Streaming', amount: 6000, day: 21, priority: 'normal', source: { k: 'a', id: cc } });
      // Acordo vencendo dia 21
      w.addPlan({ name: 'Acordo Banco', kind: 'acordo', amount: 70000, n: 6, day: 21, startMonth: '2026-04', source: { k: 'a', id: cc } });
      // Próximo salário dia 28/04 (mantém o horizonte dentro de abril)
      w.addBill({ dir: 'in', name: 'Salário', amount: 400000, day: 28, startMonth: '2026-04', source: { k: 'a', id: cc } });

      w.date = '2026-04-20';
      const plan = paymentPlan(w.snapshot(), w.date, 160000);
      t.assert(plan.now.length >= 3, 'Sugestão alocou saldo disponível nos compromissos prioritários');
      t.eq(plan.now[0].o.title, 'Luz', '1º da fila: Luz essencial com >15 dias de atraso');
      t.eq(plan.now[1].o.title, 'Acordo Banco', '2º da fila: Parcela de acordo');
      t.eq(plan.now[2].o.title, 'Fatura Cartão', '3º da fila: Fatura de cartão (pagamento parcial com saldo restante)');
      t.moneyEq(plan.now[2].pay, 60000, 'Pagamento parcial exato da fatura (R$ 600 de R$ 800)');
      t.assert(plan.later.some((x) => x.o.title === 'Streaming'), 'Streaming normal enviado para Pode esperar');
    },
  },

  {
    id: 'continuous-60d-stress',
    name: '7. Simulação contínua de 60 dias com pulos e ajustes mensais',
    desc: 'Avança 60 dias alternando uso, ausências, mudança de valor variável, "sem cobrança" e "já paga fora do app", checando invariantes todos os dias.',
    run(t) {
      const w = new ScenarioWorld('2026-03-01');
      const bank = w.addInst({ name: 'Banco Real', color: '#7C8CFF' });
      const cc = w.addAcct({ kind: 'corrente', name: 'Conta', institutionId: bank, opening: 100000, overdraftLimit: 100000 });
      const bSal = w.addBill({ dir: 'in', name: 'Salário', amount: 450000, day: 5, source: { k: 'a', id: cc } });
      const bLuz = w.addBill({ dir: 'out', name: 'Luz', amount: 20000, day: 15, variable: true, priority: 'essencial', source: { k: 'a', id: cc } });
      const bClube = w.addBill({ dir: 'out', name: 'Clube', amount: 15000, day: 18, source: { k: 'a', id: cc } });
      const bAgua = w.addBill({ dir: 'out', name: 'Água', amount: 9000, day: 12, source: { k: 'a', id: cc } });

      // Ajustes em março: Luz veio R$ 285,00; Clube sem cobrança em março; Água já paga fora do app
      w.addOcc(bLuz, '2026-03', { amount: 28500 });
      w.addOcc(bClube, '2026-03', { skip: true });
      w.addOcc(bAgua, '2026-03', { settled: true });

      let checkedDays = 0;
      w.advance(60, (d) => {
        checkedDays++;
        const day = Number(d.slice(8));
        const ym = ymOf(d);
        // Simula usuário pulando dias 10..17 de abril sem registrar nada
        if (ym === '2026-04' && day >= 10 && day <= 17) return;
        if (day === 5) w.pay(`b:${bSal}:${ym}`, { from: { k: 'a', id: cc } });
        if (ym === '2026-03' && day === 15) w.pay(`b:${bLuz}:2026-03`, { from: { k: 'a', id: cc } });
      });

      t.eq(checkedDays, 60, '60 dias validados com invariantes íntegras');
      const late = lateBills(w.snapshot(), w.date);
      // Em março: Luz paga, Clube skip, Água settled -> 0 atrasadas de março.
      // Em abril: Água (12), Luz (15) e Clube (18) não pagas -> 3 atrasadas!
      t.eq(late.length, 3, 'Ajustes de março (valor, skip, já paga) respeitados e 3 atrasos de abril detectados');
      const pj = projection(w.snapshot(), w.date);
      t.assert(Number.isFinite(pj.end), `Projeção calculada sem erro (${money(pj.end)})`);
    },
  },
];

export function runAllTests() {
  const started = Date.now();
  const results = [];
  for (const sc of SCENARIOS) {
    const ctx = createCtx();
    const t0 = Date.now();
    let error = null;
    try {
      sc.run(ctx);
    } catch (e) {
      error = e?.message || String(e);
    }
    results.push({
      id: sc.id,
      name: sc.name,
      desc: sc.desc,
      ok: !error,
      error,
      checks: ctx.checks,
      ms: Date.now() - t0,
    });
  }
  const passed = results.filter((r) => r.ok).length;
  const totalChecks = results.reduce((a, r) => a + r.checks.length, 0);
  return {
    ok: passed === results.length,
    passed,
    failed: results.length - passed,
    total: results.length,
    totalChecks,
    ms: Date.now() - started,
    results,
  };
}

/* ---------- Cenários interativos carregáveis no Modo de Teste ---------- */
export const INTERACTIVE_SCENARIOS = [
  {
    id: 'away-12-days',
    name: 'Ausência de 12 dias + contas atrasadas',
    desc: 'Simula voltar ao Pago depois de 12 dias sem lançar nada, com 2 contas vencidas e Resumo do período pronto.',
    lastSeenOffset: -12,
    async populate(store, seedCategories, td) {
      const start = addDays(td, -30);
      const ym = ymOf(td);
      const cat = await seedCategories();
      const bank = await store.save('inst', { name: 'Banco Horizonte', color: '#7C8CFF' });
      const cc = await store.save('acct', { kind: 'corrente', name: 'Conta Principal', institutionId: bank, opening: -45000, openingDate: start, overdraftLimit: 150000 });
      await store.save('card', { kind: 'credito', name: 'Cartão Horizonte', institutionId: bank, limit: 250000, closingDay: 5, dueDay: 12, openInv: 78000, openRest: 60000, openRestN: 3, openingDate: start });
      const dayA = Math.max(1, Number(addDays(td, -8).slice(8)));
      const dayB = Math.max(1, Number(addDays(td, -4).slice(8)));
      await store.save('bill', { dir: 'out', name: 'Energia elétrica', amount: 23500, day: dayA, priority: 'essencial', startMonth: ymOf(addDays(td, -8)), categoryId: cat['saida:Contas da casa'], source: { k: 'a', id: cc }, method: 'boleto', active: true });
      await store.save('bill', { dir: 'out', name: 'Internet fibra', amount: 11990, day: dayB, priority: 'importante', startMonth: ymOf(addDays(td, -4)), categoryId: cat['saida:Contas da casa'], source: { k: 'a', id: cc }, method: 'auto', active: true });
      await store.save('bill', { dir: 'in', name: 'Salário', amount: 420000, day: 5, startMonth: addMonths(ym, 1), categoryId: cat['entrada:Salário'], source: { k: 'a', id: cc }, method: 'ted', active: true });
      await store.save('tx', { type: 'saida', amount: 14500, date: addDays(td, -15), from: { k: 'a', id: cc }, categoryId: cat['saida:Mercado'], method: 'pix', desc: 'Mercado antes da pausa' });
    },
  },
  {
    id: 'salary-2x-cofrinho',
    name: 'Salário 2x/mês + Cofrinho + Cartão parcelado',
    desc: 'Usuário que recebe vale + salário, tem VA, cofrinho em 45% da meta e compras parceladas.',
    lastSeenOffset: -1,
    async populate(store, seedCategories, td) {
      const start = addDays(td, -35);
      const ym = ymOf(td);
      const cat = await seedCategories();
      const bank = await store.save('inst', { name: 'Nubank', color: '#C08CF5' });
      const cc = await store.save('acct', { kind: 'corrente', name: 'NuConta', institutionId: bank, opening: 145000, openingDate: start, overdraftLimit: 0 });
      const va = await store.save('acct', { kind: 'voucher', name: 'Vale-alimentação', voucherKind: 'alimentacao', opening: 52000, openingDate: start });
      const cof = await store.save('acct', { kind: 'cofrinho', name: 'Viagem em família', institutionId: bank, goal: 400000, targetDate: `${addMonths(ym, 8)}-01`, opening: 120000, openingDate: start });
      const card = await store.save('card', { kind: 'credito', name: 'Roxinho', institutionId: bank, limit: 400000, closingDay: 8, dueDay: 15, openInv: 42000, openRest: 0, openRestN: 1, openingDate: start });
      await store.save('tx', { type: 'transf', amount: 60000, date: addDays(td, -6), from: { k: 'a', id: cc }, to: { k: 'a', id: cof }, desc: 'Guardar Viagem em família' });
      await store.save('tx', { type: 'saida', amount: 90000, installments: 6, date: addDays(td, -10), from: { k: 'c', id: card }, categoryId: cat['saida:Outros'], method: 'credito', desc: 'Eletrodoméstico 6x' });
      await store.save('bill', { dir: 'in', name: 'Salário (vale 40%)', amount: 200000, day: 15, startMonth: ym, categoryId: cat['entrada:Salário'], source: { k: 'a', id: cc }, method: 'ted', active: true });
      await store.save('bill', { dir: 'in', name: 'Salário (saldo 60%)', amount: 300000, day: 30, startMonth: ym, categoryId: cat['entrada:Salário'], source: { k: 'a', id: cc }, method: 'ted', active: true });
      await store.save('bill', { dir: 'in', name: 'Recarga VA', amount: 80000, day: 1, startMonth: ym, categoryId: cat['entrada:Benefícios'], source: { k: 'a', id: va }, active: true });
      await store.save('bill', { dir: 'out', name: 'Aluguel', amount: 165000, day: 5, priority: 'essencial', startMonth: ym, categoryId: cat['saida:Moradia'], source: { k: 'a', id: cc }, method: 'pix', active: true });
    },
  },
  {
    id: 'debt-reneg-crisis',
    name: 'Crise de dívidas (pronto para Renegociar)',
    desc: 'Cheque especial usado, 3 contas atrasadas, fatura alta e dívida avulsa — ideal para testar Sugestão e Renegociar.',
    lastSeenOffset: -7,
    async populate(store, seedCategories, td) {
      const start = addDays(td, -45);
      const ymPrev = addMonths(ymOf(td), -1);
      const cat = await seedCategories();
      const bank = await store.save('inst', { name: 'Banco Vermelho', color: '#F2716B' });
      const cc = await store.save('acct', { kind: 'corrente', name: 'Conta Corrente', institutionId: bank, opening: -210000, openingDate: start, overdraftLimit: 250000 });
      await store.save('acct', { kind: 'corrente', name: 'Conta Reserva', institutionId: bank, opening: 115000, openingDate: start, overdraftLimit: 0 });
      await store.save('acct', { kind: 'divida', name: 'Cheque especial parcelado', institutionId: bank, opening: -340000, openingDate: start });
      await store.save('card', { kind: 'credito', name: 'Cartão Gold', institutionId: bank, limit: 350000, closingDay: 10, dueDay: 18, openInv: 185000, openRest: 120000, openRestN: 4, openingDate: start });
      await store.save('bill', { dir: 'out', name: 'Aluguel', amount: 130000, day: 5, priority: 'essencial', startMonth: ymPrev, categoryId: cat['saida:Moradia'], source: { k: 'a', id: cc }, method: 'pix', active: true });
      await store.save('bill', { dir: 'out', name: 'Luz', amount: 26000, day: 8, priority: 'essencial', startMonth: ymPrev, categoryId: cat['saida:Contas da casa'], source: { k: 'a', id: cc }, method: 'boleto', active: true });
      await store.save('bill', { dir: 'out', name: 'Água', amount: 11500, day: 10, priority: 'essencial', startMonth: ymPrev, categoryId: cat['saida:Contas da casa'], source: { k: 'a', id: cc }, method: 'boleto', active: true });
      await store.save('plan', { name: 'Acordo empréstimo', kind: 'acordo', institutionId: bank, amount: 42000, n: 18, paidBefore: 2, day: 15, startMonth: ymPrev, categoryId: cat['saida:Dívidas e acordos'], source: { k: 'a', id: cc }, openingDate: start });
    },
  },
];
