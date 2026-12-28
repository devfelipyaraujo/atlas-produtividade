# Melhorias sugeridas — Atlas Produtividade + ANPD

Documento criado em 28/12/2026 pelo Javis (Muse), a pedido do Felipy, logo após a integração do material ANPD ao Atlas (ver `ALTERACOES-ANPD-28-12-2026.md`). São ideias para levar adiante depois de alguns dias de uso real do que já está pronto — o uso deve confirmar a prioridade antes de implementar.

Contexto: preparação para o concurso da ANPD (prova em 18/04/2027), estudo estruturado de 28/12/2026 a 09/04/2027, 2 períodos de 2h de segunda a sexta, 15 ciclos semanais já criados no Atlas, área "Questões ANPD" (`/anpd`) com resumos, 1.800 questões certo/errado e direcionamento pelo conteúdo do dia.

---

## Prioridade 1 — Horários fixos de estudo + lembrete

**Problema:** os dois períodos diários de 2h ainda não têm horário fixo definido. Constância vale mais que recurso novo.

**Ideia:**
- Permitir configurar os horários dos dois períodos (ex.: 06h–08h e 19h–21h) nas configurações de Estudos.
- Lembrete antes de cada período (notificação do PWA quando permitido; no mínimo, destaque visual no app ao abrir: "seu bloco de LGPD começa às 19h").
- Na aba "Questões de hoje", mostrar os dois blocos do dia com horário e status (pendente / em andamento / concluído), ligando o bloco à sessão do cronômetro.

**Aceite:** Felipy define os horários uma vez; o app mostra o bloco do dia com horário e avisa no início de cada período.

## Prioridade 2 — Sincronizar o progresso das questões na conta

**Problema:** hoje o progresso de questões (respostas, acertos, erros, pontuação líquida) fica em `localStorage` versionado (`atlas-anpd-progress-v1`), só no navegador/aparelho. Trocar de aparelho ou limpar o navegador apaga o histórico — justamente o dado mais valioso para a Fase 3 (revisão das erradas).

**Ideia:**
- Persistir o progresso no Supabase, seguindo o padrão já existente do app (Auth + Postgres/RLS, Dexie offline), com sincronização quando houver rede.
- Manter o `localStorage` como cache/offline e migrar o progresso existente na primeira sincronização, sem perder respostas já dadas.
- Modelo mínimo por resposta: usuário, matéria (slug), questão (número), resposta dada (certo/errado/branco), acertou, data/hora. Estatísticas derivadas, não armazenadas.

**Aceite:** responder questões num aparelho e ver o mesmo progresso em outro, logado na mesma conta; uso offline continua funcionando e sincroniza depois.

## Prioridade 3 — Repetição espaçada das questões erradas

**Problema:** errar uma questão e só revê-la na Fase 3 (semanas depois) fixa pouco. Revisão espaçada é onde o conteúdo gruda.

**Ideia:**
- Ao errar (ou deixar em branco) uma questão, agendar revisões automáticas em +1, +3 e +7 dias (ajustável). Acertar na revisão avança o intervalo; errar de novo reinicia.
- Nova visão "Revisões de hoje" na área Questões ANPD, com a fila do dia separada das questões de conteúdo novo.
- O bloco de 10 min de revisão de erros previsto no cronograma passa a ser alimentado por essa fila.
- Depende da Prioridade 2 para o agendamento sobreviver à troca de aparelho (pode nascer local e migrar junto).

**Aceite:** questão errada hoje reaparece amanhã na fila de revisão; acertando nas revisões, ela sai da fila.

## Prioridade 4 — Painel de evolução por matéria e seção

**Problema:** sem enxergar onde está fraco, o Felipy não consegue ajustar os pesos do cronograma (ex.: dar mais blocos a uma matéria com líquida baixa).

**Ideia:**
- Gráfico simples de pontuação líquida Cebraspe (acertos − erros) por matéria e por seção de conteúdo, com evolução ao longo das semanas.
- Destaque das 5 seções mais fracas e das matérias abaixo da meta de horas do ciclo.
- Relatório semanal automático (planejado × realizado: horas, questões, líquida), reaproveitando Dashboard/Resumo da Semana existentes.

**Aceite:** numa tela, ver líquida por matéria/seção e comparar semanas.

## Prioridade 5 — Simulado cronometrado no formato da prova

**Problema:** praticar por faixa de conteúdo não treina gestão de tempo nem a decisão de deixar em branco (na Cebraspe, uma errada anula uma certa).

**Ideia:**
- Simulado misto cronometrado (ex.: 60–120 itens de todas as matérias, proporcional aos pesos), com correção só ao final, líquida, tempo por item e revisão comentada depois.
- Modo discursiva: tema sorteado dos prováveis, editor com contagem de linhas/caracteres, cronômetro e checklist de critérios de correção para autoavaliação.
- Histórico de simulados para acompanhar a evolução até 18/04/2027; uso principal na Fase 3 e na semana final (12–17/04).

**Aceite:** fazer um simulado completo cronometrado e ver líquida, tempo e revisão das erradas ao final.

## Prioridade 6 — Flashcards a partir dos resumos e das erradas

**Problema:** alguns conteúdos (prazos, definições, comparações) fixam melhor em cartões curtos de memorização ativa.

**Ideia:**
- Gerar flashcards das seções "pegadinhas Cebraspe" dos resumos e automaticamente das questões erradas (frente: conceito; verso: regra + por que a assertiva estava errada).
- Revisão rápida de 5–10 min integrada à fila de repetição espaçada (Prioridade 3), sem virar um segundo sistema.

**Aceite:** abrir a revisão do dia e passar pelos cartões vencidos em poucos minutos.

## Prioridade 7 — Backup/exportação do progresso

**Problema:** enquanto a sincronização (Prioridade 2) não existe, um backup manual protege o histórico.

**Ideia:**
- Botão exportar/importar progresso de questões em JSON na área Questões ANPD (o painel local anterior já tinha esse recurso).
- Incluir o progresso de questões no backup geral existente em Configurações.

**Aceite:** exportar, limpar o navegador, importar e recuperar respostas e estatísticas.

## Prioridade 8 — Ajustes finos do direcionamento por conteúdo

**Problema conhecido:** as faixas diárias variam de tamanho (matérias frequentes ~8–11 questões/bloco; raras 25–50), consequência de cobrir as 100 questões sem repetição.

**Ideia (só se o uso mostrar incômodo):**
- Opção de faixa fixa de ~20 questões por bloco, completando com revisões de erradas quando a faixa de conteúdo novo for menor.
- Permitir remarcar um bloco perdido para o próximo dia útil sem quebrar o mapa do cronograma (hoje a regra do plano é deslocar, não dobrar).

**Aceite:** bloco diário sempre com volume parecido de questões, sem perder a cobertura das 1.800.

---

## Ordem sugerida de execução

1. Horários fixos + lembrete (rápido, impacto imediato na rotina).
2. Backup/exportação do progresso (proteção barata enquanto não há sincronização).
3. Sincronização do progresso na conta (base para o resto).
4. Repetição espaçada das erradas.
5. Painel de evolução por matéria/seção.
6. Simulado cronometrado + discursiva (antes da Fase 3, ou seja, até meados de março/2027).
7. Flashcards integrados à revisão.
8. Ajustes finos de faixa, apenas se o uso pedir.

## O que NÃO fazer por enquanto

- Não adicionar conteúdo novo (mais questões/resumos) antes de o Felipy avançar no material atual — 1.800 questões já cobrem o plano até a prova.
- Não criar um segundo sistema de revisão paralelo aos ciclos; tudo deve se encaixar no fluxo ciclo → sessão → questões do conteúdo do dia.
- Não quebrar o funcionamento offline do material ANPD nem os dados existentes do usuário em nenhuma das melhorias.
