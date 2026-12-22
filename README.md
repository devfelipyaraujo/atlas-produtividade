# ATLAS — Plataforma de Produtividade, Rotina e Estudos

Aplicação web responsiva e instalável como PWA para organização pessoal, gerenciamento de tarefas, agenda integrada, módulo **Meu Tempo**, controle de estudos com cronômetro persistente + Pomodoro, **Ciclos de Estudos**, metas, pontuação transparente de produtividade, relatórios exportáveis (PDF/CSV), histórico completo e **Resumo da Semana** automático.

## Arquitetura

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, TanStack Query, Zustand, Recharts, Lucide, `@dnd-kit`, `jspdf`, Dexie (IndexedDB offline cache + fila de sincronização), `vite-plugin-pwa` (Workbox + Web Push).
- **Backend (Fonte Oficial na Nuvem)**: Supabase (`sa-east-1`, PostgreSQL 17, Supabase Auth OTP 6 dígitos, Row Level Security estrita em todas as 22 tabelas + `v_unified_timeline` com `security_invoker = true`, Supabase Realtime, Supabase Storage para avatares, Edge Functions).

## Execução Local

```bash
npm install
npm run dev
```

Build de produção e testes:

```bash
npm test
npm run build
```

## Configurações Finais no Painel Supabase

1. **Template de e-mail para código OTP de 6 dígitos**:
   - No Supabase Dashboard → **Authentication → Email Templates → Magic Link** (e **Confirm signup**), inclua `{{ .Token }}`:
   ```html
   <h2>Seu código de acesso ao ATLAS</h2>
   <p>Digite este código de 6 dígitos no aplicativo:</p>
   <p style="font-size:28px;font-weight:bold;letter-spacing:6px;">{{ .Token }}</p>
   <p>Ou clique para entrar diretamente: <a href="{{ .ConfirmationURL }}">Entrar no ATLAS</a></p>
   ```
   - Em **Authentication → URL Configuration**, adicione `http://localhost:5173` e sua URL de produção (Vercel/Netlify).

2. **Edge Functions (E-mail Semanal e Exclusão de Conta)** — opcionais para produção:
   ```bash
   npx supabase functions deploy send-weekly-summary --project-ref kfcwhktaurtdqpsdsqhb
   npx supabase functions deploy delete-account --project-ref kfcwhktaurtdqpsdsqhb
   npx supabase secrets set RESEND_API_KEY=re_xxx ATLAS_EMAIL_FROM="ATLAS <no-reply@seudominio.com>" --project-ref kfcwhktaurtdqpsdsqhb
   ```

3. **Web Push PWA (Opcional)**:
   - Gere um par de chaves VAPID (`npx web-push generate-vapid-keys`) e adicione a chave pública em `VITE_VAPID_PUBLIC_KEY` no `.env` / painel da hospedagem.
