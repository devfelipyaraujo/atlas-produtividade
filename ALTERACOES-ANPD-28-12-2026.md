# Alterações feitas em 28/12/2026 (Javis/Muse, a pedido do Felipy)

## 1. Correção de bug — campo Tempo do ciclo
- `src/features/cycles/CyclesPage.tsx` (linha ~823): `step="0.5"` → `step="0.25"`, mantendo `min={0.25}`.
- Causa: com `min={0.25}` + `step="0.5"`, a validação do navegador só aceitava 0,25/0,75/1,25/1,75/2,25…; valores redondos (2, 3, 4 — inclusive os padrões do formulário) eram rejeitados e nenhum ciclo podia ser salvo com 2h por matéria.
- Outros campos de horas foram conferidos e estavam corretos.

## 2. Integração do material ANPD (questões + resumos) ao Atlas
Material de estudo para o concurso da ANPD (prova 18/04/2027): 18 matérias, resumo direcionado + 100 questões certo/errado estilo Cebraspe com gabarito comentado por matéria (1.800 no total), cronograma datado 28/12/2026–09/04/2027 (75 dias, 2 blocos de 2h/dia, 3 fases).

### Arquivos novos
- `public/anpd/` — 20 JSONs (~1,34 MB): 18 matérias (resumo markdown + questões com seção/texto/resposta/comentário), `indice.json`, `cronograma.json` (75 dias/150 blocos, faixa de questões por bloco). Carregados sob demanda via fetch com `import.meta.env.BASE_URL`; fora do bundle JS.
- `src/features/anpd/anpdData.ts` — tipos, mapa explícito nome-da-matéria-no-Atlas → slug (18 matérias, sem depender de IDs internos), carregamento com cache, progresso em localStorage versionado (`atlas-anpd-progress-v1`), estatísticas/pontuação líquida Cebraspe (acertos − erros) e direcionamento (`blocoDaMateriaNoDia`, `proximaFaixaDaMateria`, `faixaAposSessao`).
- `src/features/anpd/AnpdPage.tsx` — área "Questões ANPD" (rota `/anpd`): aba "Questões de hoje" (2 blocos do dia pelo cronograma, seletor de data), aba Matérias (progresso/líquida/próxima faixa), visão da matéria com abas Resumo/Questões, prática CERTO/ERRADO/Em branco com correção imediata + comentário, filtros (conteúdo do dia/todas/só erradas), limpar respostas, simulado misto de 40 itens nos blocos do Passo Estratégico.
- `src/features/anpd/markdown.tsx` — renderizador de markdown enxuto próprio (nós React, sem HTML cru, sem dependência nova; o projeto não tinha lib de markdown).
- `src/features/anpd/__tests__/anpdData.test.ts` — 6 testes da lógica de direcionamento/líquida.

### Arquivos alterados (mínimo)
- `src/app/App.tsx` — rota lazy `/anpd`.
- `src/components/layout/AppShell.tsx` — item "Questões ANPD" no menu lateral (seção Estudos, ícone GraduationCap).
- `src/features/timer/TimerPage.tsx` — ao finalizar sessão de matéria ANPD, banner "Questões do conteúdo de hoje" → `/anpd?materia=<slug>&aba=questoes`.
- `src/features/studies/StudiesPage.tsx` — mesmo banner após registrar sessão manual + botão "Questões ANPD" na barra superior.
- `vite.config.ts` — `json` no precache do PWA (material offline após atualizar o app).

### Direcionamento por conteúdo do dia
As questões já eram agrupadas por seção de conteúdo dentro de cada matéria. Cada ocorrência da matéria nas Fases 1–2 do cronograma avança nas seções/questões em ordem (peso Fase 1 : Fase 2 = 1 : 2, cortes alinhados a fim de seção quando possível); a união das faixas cobre 1–100 por matéria exatamente uma vez. Fase 3 = revisão priorizando erradas/em branco/não respondidas; Passo Estratégico = simulado misto. Ao finalizar uma sessão: faixa do dia se a matéria cai hoje; senão, próxima faixa não feita; esgotado o conteúdo novo, revisão.

Exemplos: 28/12/2026 → LGPD itens 1–6 + Português 1–10; 22/02/2027 → LGPD 49–63 + Português 51–66; 22/03/2027 → revisão priorizando erradas.

Ressalva: matérias frequentes têm faixas menores que ~20/bloco (LGPD/Segurança média 8,3; núcleo 11,1) e raras têm faixas grandes (25–50), consequência de cobrir as 100 sem repetir.

### Decisões e limites
- Dados estáticos no front + progresso local versionado; nenhuma tabela nova no Supabase, nenhuma migração, dados do usuário intactos.
- Progresso de questões fica no navegador/aparelho (não sincroniza entre dispositivos como as sessões).

### Validação feita
- Dados conferidos: 18 × 100 = 1.800 questões (908 CERTO/892 ERRADO), gabarito/comentário em todas; 75 dias/150 blocos conferidos contra o cronograma; faixas sem sobreposição/lacuna.
- Build completo numa cópia do projeto: `npm run build` passou (tsc + Vite + PWA), `npm test` 19/19 (13 pré-existentes + 6 novos).
- Gravação na pasta APP TAREFAS conferida por listagem.

## Publicação (pendente — fazer upload no GitHub)
O site no ar é o GitHub Pages (`devfelipyaraujo/atlas-produtividade`, workflow `deploy-pages.yml` em push na `main`). Para publicar a correção + integração, na pasta APP TAREFAS:

```bash
git add -A
git commit -m "Corrige campo Tempo do ciclo e integra questões/resumos ANPD com direcionamento por conteúdo do dia"
git push origin main
```

Depois do deploy, recarregar o Atlas (PWA atualiza sozinho; fechar/reabrir a aba se preciso). Só então criar os 15 ciclos semanais na interface (um por semana do cronograma, 10 matérias × 2h, meta semanal 20h) — o formulário da Semana 1 ficou aberto e preenchido no Chrome do Felipy, mas pode ser refeito.

## Ajuste posterior — aliases de nomes reais das disciplinas (28/12/2026)

A pedido do Felipy, as matérias cadastradas no Atlas serão renomeadas na interface para os nomes reais das disciplinas no Estratégia Concursos (ex.: "Proteção de Dados / LGPD" → "Proteção de Dados Pessoais e Obrigações das Plataformas Digitais"). Para o vínculo matéria → material ANPD não quebrar, `ATLAS_NAME_TO_ANPD_SLUG` em `src/features/anpd/anpdData.ts` passou a aceitar tanto os nomes curtos quanto os nomes reais das 7 matérias renomeadas (LGPD, Direito Administrativo, Engenharia de Software, Ética, Marco Civil, Crianças/Adolescentes e Governança de TI), e a área Questões ANPD passou a exibir os nomes reais (`anpdDisplayName` em `AnpdPage.tsx`). Teste novo cobrindo os nomes reais em `src/features/anpd/__tests__/anpdData.test.ts`. Dados em `public/anpd/` não foram alterados. **Falta publicar este ajuste** (commit/push na `main` pela outra IA) para o banner pós-sessão e a exibição dos nomes reais valerem no site; até lá, o vínculo continua funcionando com os nomes curtos atuais.

## Ajuste posterior — cronograma deslocado +1 dia útil (28/12/2026)

A pedido do Felipy, o estudo estruturado passou a começar **terça 29/12/2026** e terminar **sábado 10/04/2027** (único sábado de estudo), deslocando a grade inteira em um dia útil e mantendo 75 dias, 150 blocos e 300h; a sequência de matérias e as faixas de questões por bloco são as mesmas, só as datas mudaram. Cada "semana" é um bloco de 5 dias de estudo (Semana 01 = 29/12/2026–04/01/2027; Semana 15 termina 10/04/2027). Fases: 1 = 29/12/2026–22/02/2027; 2 = 23/02–22/03/2027; 3 = 23/03–10/04/2027 (sem conteúdo novo a partir de 05/04). Feriados na grade nova: 01/01/2027 (Semana 01), Carnaval 08/02 (Semana 06) e 09/02/2027 (Semana 07), Sexta-feira Santa 26/03/2027 (Semana 13), todos como bloco opcional/reposição.

Arquivos regenerados e gravados nesta pasta: os 20 JSONs de `public/anpd/` (cronograma com datas novas; `nomeAtlas` agora com os nomes reais das disciplinas). Também atualizados fora do projeto: `00-cronograma-de-estudos.md` na pasta QUESTOES e o painel local `PAINEL\index.html`. A especificação exata para atualizar nome/datas/descrição dos 15 ciclos na interface está em `CICLOS-NOVAS-DATAS.md` nesta pasta. **Falta publicar** (commit/push na `main` pela outra IA) para as datas novas valerem no site e no APK; sem isso, a aba "Questões de hoje" continua seguindo a grade antiga. Observação: há um comentário em `src/features/anpd/AnpdPage.tsx` citando o intervalo antigo (28/12/2026–09/04/2027) — cosmético, atualizar se conveniente.

## Banco comentado importado + gabaritos enriquecidos (30/12/2026)

A pedido do Felipy, o banco de questões comentado dele (pasta `CONCURSO\ANPD_2026_2027\QUESTOES\banco-questoes-anpd-comentado-importacao`, 1.700 itens inéditos padrão Cebraspe inspirados em provas de cargos equivalentes, 17 matérias × 100, sem Passo Estratégico; 1.630 certo/errado + 70 discursivas com espelho) foi incorporado ao Atlas como questões extras por matéria: campo `banco` em cada JSON de `public/anpd/` (17 matérias com 100; Passo Estratégico com 0), `totalBanco` no `indice.json` e filtro "Banco comentado (100)" na tela da matéria em Questões ANPD, com explicação após responder e botão de espelho de correção nos itens discursivos. O progresso do banco usa slug próprio (`<slug>-banco`) e não entra no contador das 1.800; as faixas do cronograma e o direcionamento por dia não mudaram. Código alterado: `src/features/anpd/anpdData.ts` e `AnpdPage.tsx` (sobre a versão já publicada com aliases/datas novas). Validação numa cópia: gerador conferiu 1.800 originais (908 C/892 E) + 1.700 do banco, 75 dias/150 blocos; `npm test` 19/19 na cópia local e `npm run build` (tsc+Vite+PWA) passou. Também foram enriquecidos 700 comentários de gabarito das questões originais (Português, Direito Administrativo, Engenharia de Software, Marco Civil, Crianças/Adolescentes, LGPD e Segurança da Informação; média de ~12–20 para ~28–32 palavras, sem trocar respostas; correção de citação no item 4 de Marco Civil: art. 5º, VI). **Falta publicar** (commit/push na `main` pela outra IA) para o banco comentado aparecer no site/APK; depois do deploy, recarregar o Atlas.

## Banco comentado: filtro de erradas/em branco + limpa seletiva (30/12/2026)

A pedido do Felipy, o filtro "Banco comentado (100)" ganhou o mesmo esquema das questões principais para refazer depois: novo filtro **"Banco: só erradas/em branco"** na tela da matéria (mesma semântica do "Só erradas/em branco" das principais — itens respondidos com erro ou marcados em branco; não respondidos não entram) e botão **"Limpar erradas/em branco do banco"**, visível nos modos do banco quando há erro/branco, que apaga somente essas respostas do slug `<slug>-banco` preservando os acertos e sem tocar no progresso das questões principais. O botão "Limpar respostas" das principais continua igual nos modos faixa/todas/erradas. Discursivas do banco (70, com espelho) não têm certo/errado nem registro de resposta, então ficam fora do filtro de erradas e aparecem só no "Banco comentado (100)". Código: `src/features/anpd/AnpdPage.tsx` (novo PracticeMode `banco-erradas`, botão contextual) e `src/features/anpd/anpdData.ts` (`keepOnlyCorrectAnswers` + `clearAnpdWrongOrBlank`), com teste novo em `__tests__/anpdData.test.ts`. Dados JSON, direcionamento por dia e ciclos intactos. Validação na cópia local sincronizada com esta pasta: `npm test` 21/21 e `npm run build` (tsc+Vite+PWA) passaram — rodar a suíte completa aqui antes do push, pois a cópia pode estar atrás. **Falta publicar** (commit/push na `main` pela outra IA); depois do deploy, recarregar o Atlas.

## Correção — "Em branco" não revela gabarito/comentário (30/12/2026)

A pedido do Felipy (com print do Item 8 de Segurança da Informação): ao marcar **"Em branco"** numa questão, o bloco "Gabarito: …" + comentário/explicação não aparece mais — o item fica marcado em branco (badge e botão destacados) para refazer depois sem ver a resposta. Ao trocar para Certo/Errado, gabarito e comentário aparecem como antes. Vale para questões principais e banco comentado (mesmo `QuestionCard`). Código: `shouldShowAnswerKey` em `src/features/anpd/anpdData.ts` (só C/E revelam), usado em `AnpdPage.tsx`, com teste novo em `__tests__/anpdData.test.ts`. Filtro só erradas/em branco, limpa seletiva, estatísticas/líquida e espelho das discursivas intactos. Validação na cópia local sincronizada com esta pasta: `npm test` 22/22 e `npm run build` (tsc+Vite+PWA) passaram. **Falta publicar junto com a mudança anterior** (filtro/limpa do banco; commit/push na `main` pela outra IA, rodando a suíte completa antes); depois do deploy, recarregar o Atlas.

## Cronômetro: pausar/retomar pela pílula flutuante (30/12/2026)

A pedido do Felipy (com print da pílula "Segurança da Inf... 00:41:53" ao lado de "Nuvem ativa"): quando há sessão de estudo ativa, o ícone da pílula no topo (visível em qualquer tela) agora pausa o cronômetro quando está rolando e retoma quando está pausado, sem precisar abrir a página do cronômetro. A página do cronômetro não foi alterada. Implementação em `src/components/layout/AppShell.tsx`: o ícone virou botão próprio chamando as mesmas funções da página (`pauseLiveStudySession`/`resumeLiveStudySession` de `src/features/studies/studiesApi.ts`, sem duplicar regra), com invalidação da query `active_study_session` — mesma fonte de estado da página, então pausar/retomar reflete imediatamente nos dois lugares e persiste na nuvem como antes. Ícone reflete a ação/estado: rolando mostra pausa, pausado mostra play. O clique no nome da matéria/tempo continua navegando para `/cronometro`, preservando o acesso à página. Erro ao pausar/retomar mostra o mesmo toast da página; botão desabilita durante a operação para evitar clique duplo. Validação na cópia local sincronizada com esta pasta (incl. `appVersion`/`vite.config` atuais): `npm test` 22/22 e `npm run build` (tsc+Vite+PWA) passaram. **Falta publicar junto com as mudanças anteriores** (filtro/limpa do banco + em branco sem gabarito; commit/push na `main` pela outra IA, rodando a suíte completa antes); depois do deploy, recarregar o Atlas.
