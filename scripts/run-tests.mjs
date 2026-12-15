import { runAllTests } from '../js/core/selftest.js';
import { estimateNetSalary, parseMoney } from '../js/lib/util.js';

const report = runAllTests();

console.log(`\nPago · Suíte de Verificação Financeira (${report.ms}ms)`);
console.log('='.repeat(60));
for (const r of report.results) {
  const mark = r.ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${r.name} (${r.checks.length} verificações · ${r.ms}ms)`);
  if (!r.ok) {
    console.error(`::error::[FAIL] ${r.name}: ${r.error}`);
  }
}

// Sanity checks on onboarding helpers (net salary estimator & BRL money parser)
const est = estimateNetSalary(500000);
if (!(est.net > 350000 && est.net < 500000 && est.inss > 0)) {
  console.error('[FAIL] Estimativa de salário líquido fora do intervalo esperado:', est);
  process.exit(1);
}
if (parseMoney('1.250,50') !== 125050 || parseMoney('-450,00', true) !== -45000 || parseMoney('300') !== 30000) {
  console.error('[FAIL] parseMoney falhou na conversão de valores BRL');
  process.exit(1);
}
console.log(`[PASS] Estimativa salário bruto R$ 5.000,00 -> líquido R$ ${(est.net / 100).toFixed(2)} & parseMoney BRL`);
console.log('='.repeat(60));
console.log(`Resultado: ${report.passed}/${report.total} roteiros aprovados (${report.totalChecks} asserções).\n`);

if (!report.ok) {
  process.exit(1);
}
