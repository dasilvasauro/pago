// Assistente inicial (onboarding) em etapas, com opção de pular em todos os passos.
// Cobre: apresentação do Pago, perfil/tema/foco, renda (líquida ou bruta, 1x ou 2x/mês),
// carteira inicial (banco, saldo, cheque especial, vouchers e cartões), contas fixas,
// lembretes/sons nativos e extras opcionais no final (cofrinho e dívida/acordo).
import * as store from '../core/store.js';
import * as notify from '../core/notify.js';
import { isNative, syncWidgets } from '../core/native.js';
import { today } from '../lib/clock.js';
import { esc, money, parseMoney, ymOf, estimateNetSalary } from '../lib/util.js';
import { icon, opt, seg, colorPicker, toast, COLORS } from '../ui/ui.js';
import { app } from '../state.js';

const BANKS = ['Nubank', 'Itaú', 'Bradesco', 'Banco do Brasil', 'Caixa', 'Santander', 'Inter', 'C6 Bank', 'Mercado Pago'];

const QUICK_BILLS = [
  { name: 'Aluguel', day: 5, priority: 'essencial', cat: 'Moradia', method: 'pix' },
  { name: 'Condomínio', day: 10, priority: 'essencial', cat: 'Moradia', method: 'boleto' },
  { name: 'Luz', day: 15, priority: 'essencial', cat: 'Contas da casa', method: 'boleto', variable: true },
  { name: 'Água', day: 15, priority: 'essencial', cat: 'Contas da casa', method: 'boleto', variable: true },
  { name: 'Internet', day: 10, priority: 'importante', cat: 'Contas da casa', method: 'auto' },
  { name: 'Celular', day: 12, priority: 'normal', cat: 'Contas da casa', method: 'auto' },
  { name: 'Gás', day: 18, priority: 'essencial', cat: 'Contas da casa', method: 'boleto', variable: true },
  { name: 'Streaming', day: 20, priority: 'normal', cat: 'Assinaturas', method: 'credito' },
];

function fmtInputMoney(cents) {
  if (!cents) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function runOnboarding({ onThemeChange, rerun = false } = {}) {
  return new Promise((resolve) => {
    const S = store.snapshot();
    const existingMember = S.byId.get(`m_${app.me}`);
    const ns = notify.settings();

    const draft = {
      step: 0,
      name: existingMember?.name && existingMember.name !== 'Você' ? existingMember.name : (app.user?.displayName || '').split(' ')[0] || '',
      color: existingMember?.color || COLORS[0],
      theme: localStorage.getItem('pago.theme') || 'system',
      heroMode: localStorage.getItem('pago.heroMode') === 'saldo' ? 'saldo' : 'divida',

      // Etapa 2: Renda
      hasIncome: true,
      salaryMode: 'liquido', // 'liquido' | 'bruto'
      grossAmount: 0,
      netAmount: 0,
      payFreq: '1x', // '1x' | '2x'
      payDay1: 5,
      payDay2: 20,
      splitPreset: '40_60', // '40_60' | '50_50' | 'custom'
      part1Amount: 0,
      part2Amount: 0,
      voucherType: 'none', // 'none' | 'alimentacao' | 'refeicao'
      voucherBal: 0,
      voucherRecharge: 0,
      voucherDay: 1,

      // Etapa 3: Carteira e Cartões
      bankName: '',
      acctName: 'Conta corrente',
      acctBal: 0,
      overdraftLimit: 0,
      cashBal: 0,
      cards: [],

      // Etapa 4: Contas fixas
      bills: [],

      // Etapa 5: Notificações
      notifOn: ns.on,
      notifLead: ns.lead,
      notifHour: ns.hour,
      notifMinute: ns.minute,
      notifSound: ns.sound,
      notifMask: ns.maskValues,

      // Etapa 6: Extras opcionais
      addCofrinho: false,
      cofName: 'Reserva de emergência',
      cofGoal: 0,
      cofBal: 0,
      cofDate: '',
      addDebt: false,
      debtName: '',
      debtKind: 'acordo',
      debtAmount: 0,
      debtN: 12,
      debtDay: 15,
      debtDown: 0,
    };

    const TOTAL = 6;
    const host = document.getElementById('gate');
    host.hidden = false;

    const finish = async (skippedAll = false) => {
      try {
        if (!skippedAll) await persistDraft(draft, onThemeChange);
        if (app.idb) await app.idb.put('meta', true, 'onboardingDone');
        syncWidgets().catch(() => {});
        notify.writeSchedule(app.idb).catch(() => {});
      } catch (e) {
        console.error(e);
        toast('Erro ao salvar parte da configuração: ' + (e.message || e));
      }
      host.hidden = true;
      host.innerHTML = '';
      resolve(!skippedAll);
    };

    const syncSplitAmounts = () => {
      const total = draft.salaryMode === 'bruto' ? estimateNetSalary(draft.grossAmount).net : draft.netAmount;
      if (draft.splitPreset === '40_60') {
        draft.part1Amount = Math.round(total * 0.4);
        draft.part2Amount = Math.max(0, total - draft.part1Amount);
      } else if (draft.splitPreset === '50_50') {
        draft.part1Amount = Math.round(total * 0.5);
        draft.part2Amount = Math.max(0, total - draft.part1Amount);
      }
    };

    const draw = () => {
      const pct = Math.round(((draft.step + 1) / TOTAL) * 100);
      host.innerHTML = `<div class="gate-card wiz-card">
        <div class="wiz-top">
          <span class="wiz-step">Etapa ${draft.step + 1} de ${TOTAL}</span>
          <button type="button" class="gate-link wiz-skipall" data-skipall>${rerun ? 'Fechar' : 'Pular tudo'}</button>
        </div>
        <div class="wiz-bar"><i style="width:${pct}%"></i></div>
        <div class="wiz-body" data-ob-body></div>
      </div>`;

      host.querySelector('[data-skipall]').onclick = () => finish(true);
      const body = host.querySelector('[data-ob-body]');

      if (draft.step === 0) renderStep1(body);
      else if (draft.step === 1) renderStep2(body);
      else if (draft.step === 2) renderStep3(body);
      else if (draft.step === 3) renderStep4(body);
      else if (draft.step === 4) renderStep5(body);
      else renderStep6(body);
    };

    /* ---------- Etapa 1: Boas-vindas e Perfil ---------- */
    const renderStep1 = (el) => {
      el.innerHTML = `
        <h2>Bem-vindo ao Pago</h2>
        <p class="gate-lead">Vamos deixar tudo com a sua cara em poucos passos. Você pode <b>pular qualquer etapa</b> e ajustar depois quando quiser.</p>
        <div class="wiz-highlights">
          <div><b>Dívida real na hora</b><span>Cheque especial, cartões, acordos e contas atrasadas calculados automaticamente.</span></div>
          <div><b>Projeção e alertas</b><span>Veja quanto sobra no fim do mês e receba lembretes antes de vencer.</span></div>
        </div>
        <form class="form" data-f>
          <label class="field"><span>Como você quer ser chamado?</span><input name="name" value="${esc(draft.name)}" placeholder="Seu nome (opcional)" maxlength="24"></label>
          <div class="field"><span>Cor do seu perfil</span>${colorPicker('color', draft.color)}</div>
          <div class="field"><span>Tema</span>${seg('theme', [['system', 'Sistema'], ['dark', 'Escuro'], ['light', 'Claro']], draft.theme)}</div>
          <div class="field"><span>Destaque na tela inicial</span>${seg('heroMode', [['divida', 'Dívida total'], ['saldo', 'Saldo total']], draft.heroMode)}</div>
          <div class="wiz-foot">
            <button type="button" class="btn ghost" data-skip>Pular</button>
            <button type="submit" class="btn primary">Continuar</button>
          </div>
        </form>`;

      const f = el.querySelector('[data-f]');
      f.querySelectorAll('input[name=theme]').forEach((r) =>
        r.addEventListener('change', () => {
          draft.theme = r.value;
          onThemeChange?.(draft.theme);
        }),
      );
      const saveStep = () => {
        draft.name = f.name.value.trim();
        draft.color = f.querySelector('input[name=color]:checked')?.value || draft.color;
        draft.theme = f.querySelector('input[name=theme]:checked')?.value || draft.theme;
        draft.heroMode = f.querySelector('input[name=heroMode]:checked')?.value || draft.heroMode;
        onThemeChange?.(draft.theme);
      };
      el.querySelector('[data-skip]').onclick = () => {
        draft.step = 1;
        draw();
      };
      f.onsubmit = (e) => {
        e.preventDefault();
        saveStep();
        draft.step = 1;
        draw();
      };
    };

    /* ---------- Etapa 2: Renda (líquido ou bruto, 1x ou 2x/mês + voucher) ---------- */
    const renderStep2 = (el) => {
      const est = estimateNetSalary(draft.grossAmount);
      const effectiveNet = draft.salaryMode === 'bruto' ? est.net : draft.netAmount;
      if (draft.payFreq === '2x' && draft.splitPreset !== 'custom') syncSplitAmounts();

      el.innerHTML = `
        <h2>Sua renda mensal</h2>
        <p class="gate-lead">Informar sua renda libera a <b>projeção do fim do mês</b> e a <b>sugestão de pagamento</b>. Informe o líquido ou o bruto, em 1 ou 2 parcelas por mês.</p>
        <form class="form" data-f>
          <div class="field"><span>Como prefere informar?</span>${seg('salaryMode', [['liquido', 'Salário líquido'], ['bruto', 'Salário bruto']], draft.salaryMode)}</div>
          ${
            draft.salaryMode === 'bruto'
              ? `<label class="field"><span>Salário bruto mensal (R$)</span><input name="gross" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.grossAmount)}"></label>
                 <div class="wiz-est" data-est>${draft.grossAmount > 0 ? `Líquido estimado: <b>${money(est.net)}</b> <small>(INSS ~${money(est.inss)} · IRRF ~${money(est.irrf)})</small>` : 'Digite o bruto para estimar o valor líquido automaticamente.'}</div>`
              : `<label class="field"><span>Salário líquido mensal (R$)</span><input name="net" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.netAmount)}"></label>`
          }
          <div class="field"><span>Frequência do recebimento</span>${seg('payFreq', [['1x', '1x por mês'], ['2x', '2x por mês (dividido)']], draft.payFreq)}</div>
          ${
            draft.payFreq === '1x'
              ? `<label class="field"><span>Dia do recebimento</span><input name="day1" type="number" min="1" max="31" value="${draft.payDay1}" inputmode="numeric"></label>`
              : `<div class="field"><span>Como é dividido?</span>${seg('splitPreset', [['40_60', '40% / 60%'], ['50_50', '50% / 50%'], ['custom', 'Valores livres']], draft.splitPreset)}</div>
                 <div class="grid2">
                   <label class="field"><span>1ª parcela / Vale (dia)</span><input name="day1" type="number" min="1" max="31" value="${draft.payDay1}" inputmode="numeric"></label>
                   <label class="field"><span>Valor 1ª (R$)</span><input name="p1" inputmode="decimal" value="${fmtInputMoney(draft.part1Amount)}" ${draft.splitPreset === 'custom' ? '' : 'readonly'}></label>
                 </div>
                 <div class="grid2">
                   <label class="field"><span>2ª parcela / Saldo (dia)</span><input name="day2" type="number" min="1" max="31" value="${draft.payDay2}" inputmode="numeric"></label>
                   <label class="field"><span>Valor 2ª (R$)</span><input name="p2" inputmode="decimal" value="${fmtInputMoney(draft.part2Amount)}" ${draft.splitPreset === 'custom' ? '' : 'readonly'}></label>
                 </div>`
          }
          <details class="hist" ${draft.voucherType !== 'none' ? 'open' : ''}>
            <summary>Recebe vale-alimentação ou refeição? (opcional)</summary>
            <div class="hist-body">
              <div class="field"><span>Tipo</span>${seg('vtype', [['none', 'Não'], ['alimentacao', 'VA'], ['refeicao', 'VR']], draft.voucherType)}</div>
              <div class="grid2">
                <label class="field"><span>Saldo atual (R$)</span><input name="vbal" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.voucherBal)}"></label>
                <label class="field"><span>Recarga mensal (R$)</span><input name="vrec" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.voucherRecharge)}"></label>
              </div>
              <label class="field"><span>Dia da recarga</span><input name="vday" type="number" min="1" max="31" value="${draft.voucherDay}" inputmode="numeric"></label>
            </div>
          </details>
          <div class="wiz-foot">
            <button type="button" class="btn ghost" data-back>Voltar</button>
            <button type="button" class="btn ghost" data-skip>Pular</button>
            <button type="submit" class="btn primary">Continuar</button>
          </div>
        </form>`;

      const f = el.querySelector('[data-f]');
      const readFields = () => {
        if (f.gross) draft.grossAmount = parseMoney(f.gross.value);
        if (f.net) draft.netAmount = parseMoney(f.net.value);
        if (f.day1) draft.payDay1 = Math.max(1, Math.min(31, Number(f.day1.value) || 5));
        if (f.day2) draft.payDay2 = Math.max(1, Math.min(31, Number(f.day2.value) || 20));
        if (draft.payFreq === '2x') {
          if (draft.splitPreset === 'custom') {
            draft.part1Amount = parseMoney(f.p1?.value || '');
            draft.part2Amount = parseMoney(f.p2?.value || '');
          } else {
            syncSplitAmounts();
          }
        }
        draft.voucherType = f.querySelector('input[name=vtype]:checked')?.value || 'none';
        draft.voucherBal = parseMoney(f.vbal?.value || '');
        draft.voucherRecharge = parseMoney(f.vrec?.value || '');
        draft.voucherDay = Math.max(1, Math.min(31, Number(f.vday?.value) || 1));
      };

      const updateLive = () => {
        readFields();
        if (f.gross) {
          const e2 = estimateNetSalary(draft.grossAmount);
          const box = el.querySelector('[data-est]');
          if (box) {
            box.innerHTML = draft.grossAmount > 0
              ? `Líquido estimado: <b>${money(e2.net)}</b> <small>(INSS ~${money(e2.inss)} · IRRF ~${money(e2.irrf)})</small>`
              : 'Digite o bruto para estimar o valor líquido automaticamente.';
          }
        }
        if (draft.payFreq === '2x' && draft.splitPreset !== 'custom') {
          syncSplitAmounts();
          if (f.p1) f.p1.value = fmtInputMoney(draft.part1Amount);
          if (f.p2) f.p2.value = fmtInputMoney(draft.part2Amount);
        }
      };

      f.gross?.addEventListener('input', updateLive);
      f.net?.addEventListener('input', updateLive);
      f.querySelectorAll('input[name=salaryMode]').forEach((r) =>
        r.addEventListener('change', () => {
          readFields();
          draft.salaryMode = r.value;
          if (draft.salaryMode === 'liquido' && !draft.netAmount && draft.grossAmount) {
            draft.netAmount = estimateNetSalary(draft.grossAmount).net;
          }
          draw();
        }),
      );
      f.querySelectorAll('input[name=payFreq]').forEach((r) =>
        r.addEventListener('change', () => {
          readFields();
          draft.payFreq = r.value;
          if (draft.payFreq === '2x') syncSplitAmounts();
          draw();
        }),
      );
      f.querySelectorAll('input[name=splitPreset]').forEach((r) =>
        r.addEventListener('change', () => {
          readFields();
          draft.splitPreset = r.value;
          syncSplitAmounts();
          draw();
        }),
      );

      el.querySelector('[data-back]').onclick = () => {
        readFields();
        draft.step = 0;
        draw();
      };
      el.querySelector('[data-skip]').onclick = () => {
        draft.grossAmount = 0;
        draft.netAmount = 0;
        draft.part1Amount = 0;
        draft.part2Amount = 0;
        draft.voucherType = 'none';
        draft.step = 2;
        draw();
      };
      f.onsubmit = (e) => {
        e.preventDefault();
        readFields();
        draft.step = 2;
        draw();
      };
    };

    /* ---------- Etapa 3: Carteira Inicial (Banco, Saldo, Cartões) ---------- */
    const renderStep3 = (el) => {
      el.innerHTML = `
        <h2>Sua carteira inicial</h2>
        <p class="gate-lead">Cadastre sua conta principal e seus cartões de crédito. Se a conta estiver no vermelho, coloque o sinal de menos (ex.: <code>-450,00</code>).</p>
        <form class="form" data-f>
          <div class="field">
            <span>Banco principal</span>
            <div class="chips wrap">${BANKS.map((b) => `<button type="button" class="chip small${draft.bankName === b ? ' on' : ''}" data-bank="${esc(b)}">${esc(b)}</button>`).join('')}</div>
            <input name="bank" value="${esc(draft.bankName)}" placeholder="Ou digite o nome do banco" maxlength="32">
          </div>
          <div class="grid2">
            <label class="field"><span>Saldo atual (R$)</span><input name="bal" inputmode="text" placeholder="0,00 ou -300,00" value="${fmtInputMoney(draft.acctBal)}"></label>
            <label class="field"><span>Cheque especial (limite)</span><input name="od" inputmode="decimal" placeholder="Opcional" value="${fmtInputMoney(draft.overdraftLimit)}"></label>
          </div>
          <label class="field"><span>Dinheiro em espécie (opcional)</span><input name="cash" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.cashBal)}"></label>

          <div class="wiz-subsec">
            <div class="wiz-subhead"><b>Cartões de crédito</b><span>${draft.cards.length} adicionado(s)</span></div>
            ${
              draft.cards.length
                ? `<ul class="wiz-list">${draft.cards
                    .map(
                      (c, i) => `<li><div><b>${esc(c.name)}</b><span>Limite ${money(c.limit)} · Fecha ${c.closingDay} · Vence ${c.dueDay}${c.openInv ? ` · Fatura ${money(c.openInv)}` : ''}</span></div><button type="button" class="btn small ghost danger-text" data-del-card="${i}">Remover</button></li>`,
                    )
                    .join('')}</ul>`
                : ''
            }
            <div class="wiz-card-add">
              <div class="grid2">
                <label class="field"><span>Nome do cartão</span><input name="cname" placeholder="Ex.: Nubank Roxinho" maxlength="30"></label>
                <label class="field"><span>Limite total (R$)</span><input name="climit" inputmode="decimal" placeholder="0,00"></label>
              </div>
              <div class="grid3">
                <label class="field"><span>Fecha dia</span><input name="cclose" type="number" min="1" max="31" value="5" inputmode="numeric"></label>
                <label class="field"><span>Vence dia</span><input name="cdue" type="number" min="1" max="31" value="12" inputmode="numeric"></label>
                <label class="field"><span>Fatura atual</span><input name="cinv" inputmode="decimal" placeholder="0,00"></label>
              </div>
              <button type="button" class="btn small ghost" data-add-card>${icon('plus')}Adicionar cartão</button>
            </div>
          </div>

          <div class="wiz-foot">
            <button type="button" class="btn ghost" data-back>Voltar</button>
            <button type="button" class="btn ghost" data-skip>Pular</button>
            <button type="submit" class="btn primary">Continuar</button>
          </div>
        </form>`;

      const f = el.querySelector('[data-f]');
      const readWallet = () => {
        draft.bankName = f.bank.value.trim();
        draft.acctBal = parseMoney(f.bal.value, true);
        draft.overdraftLimit = Math.max(0, parseMoney(f.od.value));
        draft.cashBal = Math.max(0, parseMoney(f.cash.value));
      };

      el.querySelectorAll('[data-bank]').forEach((b) =>
        b.addEventListener('click', () => {
          readWallet();
          draft.bankName = b.dataset.bank;
          draw();
        }),
      );
      el.querySelectorAll('[data-del-card]').forEach((b) =>
        b.addEventListener('click', () => {
          readWallet();
          draft.cards.splice(Number(b.dataset.delCard), 1);
          draw();
        }),
      );
      el.querySelector('[data-add-card]').onclick = () => {
        readWallet();
        const name = f.cname.value.trim();
        if (!name) return toast('Informe o nome do cartão.');
        draft.cards.push({
          name,
          limit: Math.max(0, parseMoney(f.climit.value)),
          closingDay: Math.max(1, Math.min(31, Number(f.cclose.value) || 5)),
          dueDay: Math.max(1, Math.min(31, Number(f.cdue.value) || 12)),
          openInv: Math.max(0, parseMoney(f.cinv.value)),
        });
        draw();
      };
      el.querySelector('[data-back]').onclick = () => {
        readWallet();
        draft.step = 1;
        draw();
      };
      el.querySelector('[data-skip]').onclick = () => {
        draft.step = 3;
        draw();
      };
      f.onsubmit = (e) => {
        e.preventDefault();
        readWallet();
        // Se preencheu nome de cartão e esqueceu de clicar em "+ Adicionar cartão", inclui automaticamente
        if (f.cname.value.trim()) {
          draft.cards.push({
            name: f.cname.value.trim(),
            limit: Math.max(0, parseMoney(f.climit.value)),
            closingDay: Math.max(1, Math.min(31, Number(f.cclose.value) || 5)),
            dueDay: Math.max(1, Math.min(31, Number(f.cdue.value) || 12)),
            openInv: Math.max(0, parseMoney(f.cinv.value)),
          });
        }
        draft.step = 3;
        draw();
      };
    };

    /* ---------- Etapa 4: Contas Fixas ---------- */
    const renderStep4 = (el) => {
      const addedNames = new Set(draft.bills.map((b) => b.name.toLowerCase()));
      el.innerHTML = `
        <h2>Contas fixas do mês</h2>
        <p class="gate-lead">Toque nas contas que você paga todo mês para já montar seu calendário e receber avisos antes do vencimento.</p>
        <div class="chips wrap">${QUICK_BILLS.map((q) => `<button type="button" class="chip small${addedNames.has(q.name.toLowerCase()) ? ' on' : ''}" data-qbill="${esc(q.name)}">${addedNames.has(q.name.toLowerCase()) ? '✓ ' : '+ '}${esc(q.name)}</button>`).join('')}</div>
        <form class="form" data-f>
          ${
            draft.bills.length
              ? `<div class="wiz-bills">${draft.bills
                  .map(
                    (b, i) => `<div class="wiz-bill-row" data-bi="${i}">
                      <div class="wiz-bill-top"><b>${esc(b.name)}</b><button type="button" class="btn small ghost danger-text" data-del-bill="${i}">Remover</button></div>
                      <div class="grid3">
                        <label class="field"><span>Valor (R$)</span><input data-bf="amount" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(b.amount)}"></label>
                        <label class="field"><span>Vence dia</span><input data-bf="day" type="number" min="1" max="31" value="${b.day}" inputmode="numeric"></label>
                        <label class="field"><span>Prioridade</span><select data-bf="priority">${[['essencial', 'Essencial'], ['importante', 'Importante'], ['normal', 'Normal']].map(([v, l]) => opt(v, l, b.priority === v)).join('')}</select></label>
                      </div>
                    </div>`,
                  )
                  .join('')}</div>`
              : `<p class="gate-note">Nenhuma conta selecionada ainda. Toque nos botões acima ou adicione uma personalizada.</p>`
          }
          <div class="grid2">
            <input name="customName" placeholder="Outra conta (ex.: Academia)" maxlength="32">
            <button type="button" class="btn small ghost" data-add-custom>${icon('plus')}Adicionar</button>
          </div>
          <div class="wiz-foot">
            <button type="button" class="btn ghost" data-back>Voltar</button>
            <button type="button" class="btn ghost" data-skip>Pular</button>
            <button type="submit" class="btn primary">Continuar</button>
          </div>
        </form>`;

      const syncBillInputs = () => {
        el.querySelectorAll('[data-bi]').forEach((row) => {
          const b = draft.bills[Number(row.dataset.bi)];
          if (!b) return;
          b.amount = Math.max(0, parseMoney(row.querySelector('[data-bf=amount]').value));
          b.day = Math.max(1, Math.min(31, Number(row.querySelector('[data-bf=day]').value) || 10));
          b.priority = row.querySelector('[data-bf=priority]').value;
        });
      };

      el.querySelectorAll('[data-qbill]').forEach((btn) =>
        btn.addEventListener('click', () => {
          syncBillInputs();
          const name = btn.dataset.qbill;
          const idx = draft.bills.findIndex((b) => b.name.toLowerCase() === name.toLowerCase());
          if (idx >= 0) draft.bills.splice(idx, 1);
          else {
            const q = QUICK_BILLS.find((x) => x.name === name);
            draft.bills.push({ name: q.name, amount: 0, day: q.day, priority: q.priority, cat: q.cat, method: q.method, variable: !!q.variable });
          }
          draw();
        }),
      );
      el.querySelectorAll('[data-del-bill]').forEach((b) =>
        b.addEventListener('click', () => {
          syncBillInputs();
          draft.bills.splice(Number(b.dataset.delBill), 1);
          draw();
        }),
      );
      el.querySelector('[data-add-custom]').onclick = () => {
        syncBillInputs();
        const inp = el.querySelector('input[name=customName]');
        const name = inp.value.trim();
        if (!name) return;
        draft.bills.push({ name, amount: 0, day: 10, priority: 'normal', cat: 'Contas da casa', method: 'boleto', variable: false });
        draw();
      };
      el.querySelector('[data-back]').onclick = () => {
        syncBillInputs();
        draft.step = 2;
        draw();
      };
      el.querySelector('[data-skip]').onclick = () => {
        draft.bills = [];
        draft.step = 4;
        draw();
      };
      el.querySelector('[data-f]').onsubmit = (e) => {
        e.preventDefault();
        syncBillInputs();
        draft.step = 4;
        draw();
      };
    };

    /* ---------- Etapa 5: Notificações e Widgets ---------- */
    const renderStep5 = (el) => {
      el.innerHTML = `
        <h2>Alertas e tela inicial</h2>
        <p class="gate-lead">${isNative() ? 'No Android, o Pago envia lembretes em segundo plano mesmo fechado — com o som que você escolher.' : 'Ative avisos para não deixar nenhuma conta ou fatura passar do prazo.'}</p>
        <form class="form" data-f>
          <label class="switch"><input type="checkbox" name="notifOn" ${draft.notifOn ? 'checked' : ''}><span>Ativar notificações de vencimento</span></label>
          <label class="field inline"><span>Avisar com antecedência</span><select name="lead">${[0, 1, 2, 3, 5].map((n) => opt(n, n === 0 ? 'No dia' : n === 1 ? '1 dia' : `${n} dias`, n === draft.notifLead)).join('')}</select></label>
          ${
            isNative()
              ? `<label class="field inline"><span>Horário diário</span><select name="time">${notify.REMINDER_TIMES.map(([lbl, h, m]) => opt(`${h}:${m}`, lbl, draft.notifHour === h && draft.notifMinute === m)).join('')}</select></label>
                 <label class="field inline"><span>Som da notificação</span><select name="sound">${notify.SOUND_OPTIONS.map(([k, l]) => opt(k, l, draft.notifSound === k)).join('')}</select></label>
                 <div class="set-actions"><button type="button" class="btn small ghost" data-hear>Ouvir som</button></div>
                 <label class="switch"><input type="checkbox" name="mask" ${draft.notifMask ? 'checked' : ''}><span>Ocultar valores nas notificações</span></label>
                 <div class="wiz-tip"><b>5 Widgets prontos para sua tela inicial</b><span>Depois de entrar, pressione a tela inicial do celular → Widgets → Pago (Resumo, Vencimentos, Lançamento Rápido, Cartões e Cofrinho).</span></div>`
              : ''
          }
          <div class="wiz-foot">
            <button type="button" class="btn ghost" data-back>Voltar</button>
            <button type="button" class="btn ghost" data-skip>Pular</button>
            <button type="submit" class="btn primary">Continuar</button>
          </div>
        </form>`;

      const f = el.querySelector('[data-f]');
      const readNotif = () => {
        draft.notifOn = !!f.notifOn?.checked;
        draft.notifLead = Number(f.lead?.value ?? 1);
        if (f.time) {
          const [h, m] = f.time.value.split(':').map(Number);
          draft.notifHour = h;
          draft.notifMinute = m;
        }
        if (f.sound) draft.notifSound = f.sound.value;
        if (f.mask) draft.notifMask = !!f.mask.checked;
      };
      f.sound?.addEventListener('change', () => {
        draft.notifSound = f.sound.value;
        notify.previewSound(draft.notifSound);
      });
      el.querySelector('[data-hear]')?.addEventListener('click', () => notify.previewSound(f.sound?.value || draft.notifSound));
      el.querySelector('[data-back]').onclick = () => {
        readNotif();
        draft.step = 3;
        draw();
      };
      el.querySelector('[data-skip]').onclick = () => {
        draft.step = 5;
        draw();
      };
      f.onsubmit = async (e) => {
        e.preventDefault();
        readNotif();
        if (draft.notifOn && notify.supported()) {
          const ok = await notify.enable();
          draft.notifOn = ok;
        }
        draft.step = 5;
        draw();
      };
    };

    /* ---------- Etapa 6: Extras Opcionais (Cofrinho & Dívida/Acordo) + Conclusão ---------- */
    const renderStep6 = (el) => {
      const net = draft.salaryMode === 'bruto' ? estimateNetSalary(draft.grossAmount).net : draft.netAmount;
      const summaryItems = [];
      if (draft.name) summaryItems.push(`Perfil: ${draft.name}`);
      if (net > 0 || (draft.payFreq === '2x' && draft.part1Amount + draft.part2Amount > 0)) {
        const inc = draft.payFreq === '2x' ? draft.part1Amount + draft.part2Amount : net;
        summaryItems.push(`Renda mensal: ${money(inc)} (${draft.payFreq === '2x' ? '2x/mês' : '1x/mês'})`);
      }
      if (draft.bankName || draft.acctBal) summaryItems.push(`Conta: ${draft.bankName || draft.acctName} (${money(draft.acctBal)})`);
      if (draft.cards.length) summaryItems.push(`${draft.cards.length} cartão(ões) de crédito`);
      if (draft.bills.length) summaryItems.push(`${draft.bills.length} conta(s) fixa(s)`);

      el.innerHTML = `
        <h2>Quase pronto! Extras opcionais</h2>
        <p class="gate-lead">Se quiser, você já pode criar um <b>cofrinho (meta)</b> ou cadastrar uma <b>dívida/acordo</b> agora. Se preferir, basta clicar direto em concluir.</p>
        <form class="form" data-f>
          <details class="hist" ${draft.addCofrinho ? 'open' : ''} data-det-cof>
            <summary>+ Criar um Cofrinho (meta de economia) · opcional</summary>
            <div class="hist-body">
              <label class="field"><span>Nome da meta</span><input name="cofName" value="${esc(draft.cofName)}" placeholder="Ex.: Reserva de emergência" maxlength="32"></label>
              <div class="grid2">
                <label class="field"><span>Meta (R$)</span><input name="cofGoal" inputmode="decimal" placeholder="5.000,00" value="${fmtInputMoney(draft.cofGoal)}"></label>
                <label class="field"><span>Já guardado (R$)</span><input name="cofBal" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.cofBal)}"></label>
              </div>
              <label class="field"><span>Data alvo (opcional)</span><input name="cofDate" type="date" value="${esc(draft.cofDate)}"></label>
            </div>
          </details>

          <details class="hist" ${draft.addDebt ? 'open' : ''} data-det-debt>
            <summary>+ Cadastrar uma Dívida / Acordo parcelado · opcional</summary>
            <div class="hist-body">
              <label class="field"><span>Nome do acordo ou empréstimo</span><input name="debtName" value="${esc(draft.debtName)}" placeholder="Ex.: Acordo cartão, Financiamento" maxlength="36"></label>
              <div class="grid2">
                <label class="field"><span>Valor da parcela (R$)</span><input name="debtAmount" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.debtAmount)}"></label>
                <label class="field"><span>Parcelas restantes</span><input name="debtN" type="number" min="1" max="120" value="${draft.debtN}" inputmode="numeric"></label>
              </div>
              <div class="grid2">
                <label class="field"><span>Vence dia</span><input name="debtDay" type="number" min="1" max="31" value="${draft.debtDay}" inputmode="numeric"></label>
                <label class="field"><span>Entrada pendente (opcional)</span><input name="debtDown" inputmode="decimal" placeholder="0,00" value="${fmtInputMoney(draft.debtDown)}"></label>
              </div>
            </div>
          </details>

          ${
            summaryItems.length
              ? `<div class="wiz-summary"><b>Resumo do que será configurado</b><ul>${summaryItems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`
              : ''
          }

          <div class="wiz-foot">
            <button type="button" class="btn ghost" data-back>Voltar</button>
            <button type="submit" class="btn primary">Concluir e abrir o Pago</button>
          </div>
        </form>`;

      const f = el.querySelector('[data-f]');
      const readExtras = () => {
        draft.addCofrinho = el.querySelector('[data-det-cof]').open;
        draft.cofName = f.cofName.value.trim();
        draft.cofGoal = Math.max(0, parseMoney(f.cofGoal.value));
        draft.cofBal = Math.max(0, parseMoney(f.cofBal.value));
        draft.cofDate = f.cofDate.value || '';

        draft.addDebt = el.querySelector('[data-det-debt]').open;
        draft.debtName = f.debtName.value.trim();
        draft.debtAmount = Math.max(0, parseMoney(f.debtAmount.value));
        draft.debtN = Math.max(1, Math.min(120, Number(f.debtN.value) || 12));
        draft.debtDay = Math.max(1, Math.min(31, Number(f.debtDay.value) || 15));
        draft.debtDown = Math.max(0, parseMoney(f.debtDown.value));
      };

      el.querySelector('[data-back]').onclick = () => {
        readExtras();
        draft.step = 4;
        draw();
      };
      f.onsubmit = async (e) => {
        e.preventDefault();
        readExtras();
        el.querySelectorAll('button').forEach((b) => (b.disabled = true));
        await finish(false);
      };
    };

    draw();
  });
}

async function persistDraft(d, onThemeChange) {
  const td = today();
  const ym = ymOf(td);
  const S = store.snapshot();
  const findCat = (kind, name) => S.cat.find((c) => c.kind === kind && c.name === name)?.id || '';

  // 1. Preferências e perfil
  localStorage.setItem('pago.heroMode', d.heroMode);
  onThemeChange?.(d.theme);
  if (d.name || d.color) {
    const mid = `m_${app.me}`;
    const prev = S.byId.get(mid);
    await store.save('member', { uid: app.me, name: d.name || prev?.name || 'Você', color: d.color || prev?.color || COLORS[0] }, mid);
  }

  // 2. Instituição & Conta principal
  let instId = null;
  let mainAcctId = null;
  if (d.bankName || d.acctBal !== 0 || d.overdraftLimit > 0 || d.cards.length > 0) {
    const bName = d.bankName || 'Meu Banco';
    instId = await store.save('inst', { name: bName, color: d.color || COLORS[0] });
    mainAcctId = await store.save('acct', {
      kind: 'corrente',
      name: d.bankName ? `Conta ${d.bankName}` : d.acctName,
      institutionId: instId,
      opening: d.acctBal,
      openingDate: td,
      overdraftLimit: d.overdraftLimit,
    });
  }

  if (d.cashBal > 0) {
    await store.save('acct', { kind: 'carteira', name: 'Dinheiro', opening: d.cashBal, openingDate: td });
  }

  // 3. Voucher (VA / VR)
  if (d.voucherType !== 'none' && (d.voucherBal > 0 || d.voucherRecharge > 0)) {
    const vLabel = d.voucherType === 'alimentacao' ? 'Vale-alimentação' : 'Vale-refeição';
    const vId = await store.save('acct', {
      kind: 'voucher',
      name: vLabel,
      voucherKind: d.voucherType,
      opening: d.voucherBal,
      openingDate: td,
    });
    if (d.voucherRecharge > 0) {
      await store.save('bill', {
        dir: 'in',
        name: `Recarga ${vLabel.toLowerCase()}`,
        amount: d.voucherRecharge,
        day: d.voucherDay,
        startMonth: ym,
        categoryId: findCat('entrada', 'Benefícios'),
        source: { k: 'a', id: vId },
        active: true,
      });
    }
  }

  // 4. Cartões de crédito
  for (const c of d.cards) {
    await store.save('card', {
      kind: 'credito',
      name: c.name,
      institutionId: instId,
      limit: c.limit,
      closingDay: c.closingDay,
      dueDay: c.dueDay,
      openInv: c.openInv,
      openRest: 0,
      openRestN: 1,
      openingDate: td,
    });
  }

  // 5. Renda (1x ou 2x por mês)
  const salaryCat = findCat('entrada', 'Salário');
  const mainRef = mainAcctId ? { k: 'a', id: mainAcctId } : null;
  if (d.payFreq === '1x') {
    const net = d.salaryMode === 'bruto' ? estimateNetSalary(d.grossAmount).net : d.netAmount;
    if (net > 0) {
      await store.save('bill', {
        dir: 'in',
        name: 'Salário',
        amount: net,
        day: d.payDay1,
        startMonth: ym,
        categoryId: salaryCat,
        source: mainRef,
        method: 'ted',
        active: true,
      });
    }
  } else {
    if (d.part1Amount > 0) {
      await store.save('bill', {
        dir: 'in',
        name: 'Salário (1ª parcela / vale)',
        amount: d.part1Amount,
        day: d.payDay1,
        startMonth: ym,
        categoryId: salaryCat,
        source: mainRef,
        method: 'ted',
        active: true,
      });
    }
    if (d.part2Amount > 0) {
      await store.save('bill', {
        dir: 'in',
        name: 'Salário (2ª parcela)',
        amount: d.part2Amount,
        day: d.payDay2,
        startMonth: ym,
        categoryId: salaryCat,
        source: mainRef,
        method: 'ted',
        active: true,
      });
    }
  }

  // 6. Contas fixas
  for (const b of d.bills) {
    if (!b.name) continue;
    await store.save('bill', {
      dir: 'out',
      name: b.name,
      amount: b.amount,
      day: b.day,
      priority: b.priority || 'normal',
      variable: !!b.variable,
      startMonth: ym,
      categoryId: findCat('saida', b.cat || 'Contas da casa'),
      source: mainRef,
      method: b.method || 'boleto',
      active: true,
    });
  }

  // 7. Notificações
  notify.saveSettings({
    ...notify.settings(),
    on: d.notifOn,
    lead: d.notifLead,
    hour: d.notifHour,
    minute: d.notifMinute,
    sound: d.notifSound,
    maskValues: d.notifMask,
  });

  // 8. Extras opcionais: Cofrinho & Dívida/Acordo
  if (d.addCofrinho && d.cofName && (d.cofGoal > 0 || d.cofBal > 0)) {
    const cofInst = instId || (await store.save('inst', { name: 'Meu Banco', color: d.color || COLORS[0] }));
    await store.save('acct', {
      kind: 'cofrinho',
      name: d.cofName,
      institutionId: cofInst,
      goal: d.cofGoal,
      targetDate: d.cofDate || '',
      opening: d.cofBal,
      openingDate: td,
      archived: false,
    });
  }

  if (d.addDebt && d.debtName && d.debtAmount > 0) {
    await store.save('plan', {
      name: d.debtName,
      kind: d.debtKind || 'acordo',
      institutionId: instId,
      amount: d.debtAmount,
      n: d.debtN,
      paidBefore: 0,
      day: d.debtDay,
      down: d.debtDown,
      downDate: d.debtDown > 0 ? td : '',
      startMonth: ym,
      categoryId: findCat('saida', 'Dívidas e acordos'),
      source: mainRef,
      method: 'boleto',
      openingDate: td,
    });
  }
}
