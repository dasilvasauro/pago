# Pago Android (APK via Capacitor + GitHub Actions)

O Pago agora gera um aplicativo Android nativo (APK) mantendo **100% do código do PWA** compartilhado e adicionando recursos nativos em Kotlin:

- **5 Widgets na Tela Inicial** (com modo privacidade `••••` integrado)
- **Notificações financeiras nativas persistentes** (`AlarmManager` + reinício automático após reboot) com **6 opções de som** e botões **Pagar agora / Adiar 1h**
- **Atalhos ao segurar o ícone** (Saída, Entrada, Vencimentos, Calculadora)
- **Barra de status/navegação** sincronizada com o tema claro/escuro e suporte ao botão voltar nativo

---

## Como baixar o APK pelo GitHub Actions

1. Faça `git push` para a branch `main` (ou acesse **Actions → Build Android APK → Run workflow** no GitHub).
2. Ao finalizar o job, baixe o artefato **`pago-android-apk`** (contendo `Pago-v1.8.0-debug.apk`).
3. Para publicar um link direto de download em **Releases**, crie e envie uma tag:
   ```bash
   git tag v1.8.0
   git push origin v1.8.0
   ```
4. Transfira/baixe o `.apk` no celular Android e toque nele para instalar (habilitando *"Instalar apps desconhecidos"* para o navegador/gerenciador de arquivos).

---

## 5 Widgets disponíveis na Tela Inicial

Pressione um espaço vazio na tela inicial do Android → **Widgets** → **Pago**:

1. **Pago · Resumo** (`4×2` / `2×2`): alterna direto no widget entre **Dívida total** e **Saldo total**, mostra variação em 30 dias, **Patrimônio líquido**, **Projeção do mês** e botão de olho para ocultar valores.
2. **Pago · Vencimentos** (`4×2`): alerta em vermelho de **contas atrasadas** + próximos vencimentos (10 dias) com botão **Pagar** direto em cada item.
3. **Pago · Lançamento Rápido** (`4×1`): barra instantânea com **− Saída**, **+ Entrada**, **Pix** e **Calc**.
4. **Pago · Cartões e Vouchers** (`4×2`): faturas abertas, barra de uso do limite dos cartões e saldos de **Vouchers (VA/VR)** e **Dinheiro**.
5. **Pago · Cofrinho** (`2×2`): progresso da sua meta ativa, dias sem guardar e botão rápido **Guardar**.

---

## Notificações financeiras e sons personalizados

Dentro do app Android, abra **Ajustes → Lembretes**:

- Ative **Notificações de vencimento** (conceda permissão no Android 13+).
- Escolha o **horário diário** e a **antecedência** (no dia, 1, 2, 3 ou 5 dias).
- Escolha o **som da notificação**:
  1. **Caixa registradora (Cha-ching)**
  2. **Moedas**
  3. **Sino nítido**
  4. **Toque limpo**
  5. **Padrão do celular**
  6. **Silencioso**
- Use **Ouvir som** e **Testar notificação** para validar na hora.
- Selecione exatamente o que avisar: contas a vencer, atrasadas, vencimento/fechamento de faturas, parcelas de acordos e receitas previstas, além da opção **Ocultar valores nas notificações**.

---

## Opcional: Assinatura Release e Firebase no GitHub Actions

O APK Debug já instala direto em qualquer Android sem configurar secrets. Se quiser gerar também um **APK Release assinado** ou incluir o `google-services.json` do projeto Firebase `pago-1124d`:

| GitHub Secret | Descrição |
| :--- | :--- |
| `FIREBASE_GOOGLE_SERVICES_JSON` | Conteúdo do `google-services.json` (app Android `app.pago.finance` no Firebase) em Base64 |
| `ANDROID_KEYSTORE_BASE64` | Arquivo `.jks` / `.keystore` em Base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Senha da keystore |
| `ANDROID_KEY_ALIAS` | Alias da chave |
| `ANDROID_KEY_PASSWORD` | Senha da chave |
