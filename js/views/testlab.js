// Laboratório interno de testes: executa a suíte de verificação financeira (7 roteiros)
// e permite carregar cenários interativos no Modo de Teste sem tocar nos dados reais.
import { runAllTests, INTERACTIVE_SCENARIOS } from '../core/selftest.js';
import { esc } from '../lib/util.js';
import { sheet, icon, toast } from '../ui/ui.js';
import { app } from '../state.js';

export function openTestLab() {
  let report = null;

  sheet({
    title: 'Laboratório de testes',
    body: `<div class="tlab" data-tlab></div>`,
    onMount(el, close) {
      const box = el.querySelector('[data-tlab]');

      const draw = () => {
        box.innerHTML = `
          <p class="form-meta">Verifica as regras financeiras do Pago com roteiros automatizados (cheque especial, cartão parcelado, ausência de dias, renegociação, cofrinhos e sugestão) ou carrega cenários prontos no <b>Modo de teste</b> sem tocar nos seus dados reais.</p>

          <div class="tlab-sec">
            <div class="tlab-head">
              <b>Suíte de verificação automática</b>
              <button type="button" class="btn small primary" data-run>${icon('flask')}${report ? 'Rodar de novo' : 'Executar 7 roteiros'}</button>
            </div>
            ${
              report
                ? `<div class="tlab-banner ${report.ok ? 'ok' : 'fail'}">
                    <b>${report.ok ? '✓ Tudo aprovado' : `✗ ${report.failed} falha(s)`}</b>
                    <span>${report.passed}/${report.total} roteiros · ${report.totalChecks} verificações · ${report.ms}ms</span>
                  </div>
                  <div class="tlab-results">
                    ${report.results
                      .map(
                        (r) => `<details class="hist tlab-item ${r.ok ? 'ok' : 'fail'}" ${r.ok ? '' : 'open'}>
                          <summary><span><b>${r.ok ? '✓' : '✗'}</b> ${esc(r.name)}</span><small>${r.checks.length} checks</small></summary>
                          <div class="hist-body">
                            <p class="form-meta">${esc(r.desc)}</p>
                            ${r.error ? `<p class="neg"><b>Falha:</b> ${esc(r.error)}</p>` : ''}
                            <ul class="tlab-checks">${r.checks.map((c) => `<li class="${c.ok ? 'ok' : 'fail'}">${c.ok ? '✓' : '✗'} ${esc(c.label)}${c.detail ? ` — ${esc(c.detail)}` : ''}</li>`).join('')}</ul>
                          </div>
                        </details>`,
                      )
                      .join('')}
                  </div>`
                : `<p class="form-meta">Roda 100% em memória e em milissegundos, sem alterar seus dados.</p>`
            }
          </div>

          <div class="tlab-sec">
            <div class="tlab-head">
              <b>Cenários interativos no Modo de teste</b>
            </div>
            <p class="form-meta">Abre o espaço isolado de testes já preenchido com o roteiro escolhido para você navegar nas telas, avançar dias e validar o comportamento real.</p>
            <div class="tlab-scenarios">
              ${INTERACTIVE_SCENARIOS.map(
                (s) => `<div class="tlab-card">
                  <div><b>${esc(s.name)}</b><span>${esc(s.desc)}</span></div>
                  <button type="button" class="btn small ghost" data-load="${esc(s.id)}">Carregar</button>
                </div>`,
              ).join('')}
            </div>
            ${
              app.test
                ? `<div class="tlab-card">
                    <div><b>Simular ausência de 10 dias agora</b><span>Avança +10 dias sem registrar nenhum lançamento e abre o Resumo de retorno.</span></div>
                    <button type="button" class="btn small primary" data-skip10>+10 dias sem registro</button>
                  </div>`
                : ''
            }
          </div>`;

        box.querySelector('[data-run]').onclick = () => {
          report = runAllTests();
          draw();
          toast(report.ok ? `Todos os ${report.total} roteiros passaram (${report.totalChecks} verificações)!` : `${report.failed} roteiro(s) falharam.`);
        };

        box.querySelectorAll('[data-load]').forEach((b) =>
          b.addEventListener('click', () => {
            close();
            app.actions.loadTestScenario(b.dataset.load);
          }),
        );

        box.querySelector('[data-skip10]')?.addEventListener('click', () => {
          close();
          app.actions.simulateAbsence(10);
        });
      };

      draw();
    },
  });
}
