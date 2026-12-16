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

## Login com Google no Android (Firebase `pago-1124d`)

O app Android usa **Google Credential Manager nativo** (seletor oficial de contas do Android, sem WebView bloqueado) integrado ao Firebase Auth (`signInWithCredential`). Como o Google exige verificar a assinatura do APK para emitir o token, basta fazer essa configuração **uma única vez**:

1. **Gere uma keystore fixa (1 vez)** para que o SHA-1 nunca mude entre builds:
   ```bash
   keytool -genkeypair -v -keystore pago-release.jks -alias pago -keyalg RSA -keysize 2048 -validity 10000
   keytool -list -v -keystore pago-release.jks -alias pago
   ```
   Anote o **`SHA1`** exibido.
2. **Cadastre o app Android no Firebase Console (`pago-1124d`):**
   - Abra **Configurações do projeto → Seus apps → Adicionar app → Android**.
   - **Nome do pacote Android:** `app.pago.finance`
   - **Certificado SHA-1:** cole o `SHA1` do passo 1.
   - Baixe o arquivo **`google-services.json`** gerado.
3. **Adicione os secrets no GitHub** (*Settings → Secrets and variables → Actions*):

| GitHub Secret | Como preencher |
| :--- | :--- |
| `FIREBASE_GOOGLE_SERVICES_JSON` | `google-services.json` convertido em Base64 (`[Convert]::ToBase64String([IO.File]::ReadAllBytes("google-services.json"))`) |
| `FIREBASE_GOOGLE_WEB_CLIENT_ID` | *(Opcional se já enviou o `google-services.json`)* Web Client ID `*.apps.googleusercontent.com` de *Authentication → Sign-in method → Google → Configuração do SDK da Web* |
| `ANDROID_KEYSTORE_BASE64` | `pago-release.jks` convertido em Base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Senha da keystore |
| `ANDROID_KEY_ALIAS` | `pago` |
| `ANDROID_KEY_PASSWORD` | Senha da chave |

4. **Gere um build Release** (tag `v*` ou *Actions → Build Android APK → Run workflow → release*) e instale o `Pago-v*-release.apk` — o botão **Entrar com Google** abrirá o seletor nativo do Android e sincronizará diretamente com seu espaço no Firestore!
