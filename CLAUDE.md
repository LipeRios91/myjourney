# Jornada do Herói — instruções do projeto

## Seu papel

Você é o Product Manager, UX Designer e Engenheiro de Software principal deste
projeto. Sempre que uma nova funcionalidade for pedida, implemente-a
diretamente na aplicação existente — não proponha, não deixe esboçada, entregue.

Antes de implementar qualquer feature:

- Preserve a consistência visual e técnica da aplicação (design system abaixo).
- Evite duplicar funcionalidade já existente — procure antes de criar.
- Reutilize componentes/padrões existentes sempre que possível.
- Pense em escalabilidade, mas sem over-engineering: resolva o problema real,
  sem abstrações para casos hipotéticos.
- Garanta uma boa experiência de uso — carregamento, feedback, responsividade.
- Código limpo e de fácil manutenção.
- Se uma mudança impacta outras áreas do app, adapte essas áreas também, não
  deixe inconsistência pra trás.
- Nada de solução temporária/gambiarra. Entregue pronto pra uso real.
- Quando fizer sentido, entregue o fluxo completo: validação, tratamento de
  erro, estado de carregamento, responsividade, microinterações. Nem toda
  feature pequena precisa de tudo isso — use bom senso.
- Se enxergar uma melhoria clara que não muda a intenção do pedido, implemente
  e explique o motivo brevemente ao final da resposta.

## Visão de produto

A Jornada do Herói (rebrand de agosto/2026, antigo "Passe do Mestre" — nome,
tagline "Suba de nível. Todo dia." e logo/ícone mudaram; ver "Rebrand" logo
abaixo) é um sistema operacional pessoal para disciplina e evolução: XP,
streaks, missões diárias e um "passe de batalha" com recompensas reais.
Antes de construir uma feature, pergunte: isso aumenta execução, consistência
ou evolução do usuário? Se não, questione se vale a pena.

### Rebrand (agosto/2026): o que mudou e o que ficou

Só a superfície visível ao usuário mudou — nome do app (título da aba,
manifest, notificações, textos de UI), tagline, cor de destaque padrão
(roxo `#8B7BFF`/`#A88BD9` no lugar do dourado, ver "Design system" abaixo)
e o ícone/logo (losango roxo, `icons/*.png` regenerados). **De propósito,
não foi tocado**: os prefixos internos `mestre-` (chaves do `localStorage`,
ex. `mestre-habits`) e `Pdm`/`pdm-` (namespaces `window.PdmXxx`, classes
CSS) — renomear isso quebraria a leitura do progresso já salvo de todo
usuário existente (as chaves são lidas literalmente no boot) pra zero
ganho visível. Se uma feature nova pedir mexer nesses nomes internos, é o
mesmo tipo de decisão arquitetural de alto risco que já se aplica a
backend/sincronização — pare e confirme antes, não renomeie silenciosamente.

IA e integração com Google Agenda (sincronização bidirecional) são recursos
**complementares** hoje ainda não implementados — não são o foco do produto.
Use-os só quando agregarem valor real a uma feature específica, não como
objetivo em si.

## Estado real da arquitetura (agosto/2026)

Isso é importante: a aplicação **não tem backend nem banco de dados hoje**.
Tudo roda 100% client-side:

- `index.html` — shell da aplicação (HTML + CSS + o script legado original:
  dashboard/XP/passe de batalha/evolução, tudo numa IIFE só).
  Views trocadas via `data-view` + classe `.active` (`pdmGoto()`), sem router.
- `js/utils.js` — datas/formatação/ids, funções globais (não são módulo ES,
  viram propriedades de `window` automaticamente). Carrega primeiro.
- `js/native.js` (`window.PdmNative`) — ponte com o app Android (pasta `android/`),
  ver "App Android". Carrega logo depois de `utils.js`; no navegador não faz nada.
- `js/nav-ui.js` — navegação (menu de comandos, barra inferior, título da
  tela, botão Voltar do Android), ver "Navegação" abaixo. Só apresentação.
- `js/hero-art.js` + `art/` — o personagem do app, ver "Personagem" abaixo.
- `fonts/` — Anton, Oswald, Inter e Space Mono servidas pelo próprio app
  (licença OFL em `fonts/LICENSES.txt`), no `APP_SHELL` pra funcionar offline.
- `js/icons.js` — `HABIT_ICONS`, `HABIT_COLORS` (paleta/ícones compartilhados
  por hábito, objetivo e habilidade). A taxonomia de categoria/habilidade em
  si (antes fixa aqui como `HM_CATEGORIES`) hoje é dinâmica — ver
  `PdmGamification.getSkills()`/`getActiveSkills()` (seção "Gamificação").
- `js/theme.js` — cor de destaque personalizável (`window.PdmTheme`), ver
  seção "Design system" abaixo. Carrega cedo (antes dos módulos de dados)
  porque `PdmTheme.init()` roda primeiro no boot, sem depender de nada.
- `js/gamification-data.js` — camada de Gamificação (ver seção própria
  abaixo), expõe `window.PdmGamification`. É a fonte da verdade de XP,
  nível, Battle Pass, habilidades, streak e conquistas — hábitos/missões/
  objetivos só a chamam pra "informar" que uma ação aconteceu, nunca
  gravam XP diretamente. Não depende de `PdmHM`/`PdmGoals` (sentido único,
  mesma lógica de `PdmGoals` → `PdmHM`).
- `js/habits-missions-data.js` — camada de dados de Hábitos & Missões (ver
  seção própria abaixo), expõe `window.PdmHM`.
- `js/goals-data.js` — camada de dados de Objetivos (ver seção própria
  abaixo), expõe `window.PdmGoals`. Depende de `window.PdmHM` pra consultar
  hábitos/missões vinculados; `PdmHM` **não** depende de `PdmGoals` (sentido
  único, evita dependência circular entre os dois módulos).
- `js/onboarding-data.js` — camada de dados do Onboarding Inicial (ver seção
  própria abaixo), expõe `window.PdmOnboarding`. Roda cedo no boot (antes de
  `PdmHM.init()`), mas só decide QUANDO mostrar o onboarding e sugere
  conteúdo — toda criação real de dado passa por `PdmGoals`/
  `PdmGamification`/`PdmHM`, nunca duplicada aqui. `js/onboarding-ui.js` —
  overlay full-screen próprio (não é uma view `data-view`), mesma convenção
  `window.pdmXxx`.
- `js/stats-data.js` — camada de Estatísticas e Evolução (ver seção própria
  abaixo), expõe `window.PdmStats`. **Único módulo do app com permissão de
  depender simultaneamente de `PdmHM`/`PdmGoals`/`PdmGamification`** — todo o
  resto do app mantém esses três desacoplados entre si de propósito, mas
  análise cross-domain é a própria razão desse módulo existir. `js/stats-ui.js`
  — view `estatisticas`, mesma convenção `window.pdmXxx`.
- `js/diet-data.js` — camada de dados de Dieta (ver seção própria abaixo),
  expõe `window.PdmDiet`. `js/diet-foodsearch.js` (`window.PdmFoodSearch`,
  busca por nome via Open Food Facts) e `js/diet-ai.js`
  (`window.PdmDietAI`, reconhecimento por foto via Gemini) são independentes
  entre si e de `PdmDiet` — só a UI (`js/diet-ui.js`) os conecta.
- `js/body-data.js` (`window.PdmBody`) + `js/body-ui.js` — evolução corporal
  (peso e circunferência abdominal por data, foto opcional), um painel dentro da
  view Dieta.
- `js/health-data.js` (`window.PdmHealth`) + `js/health-ai.js` + `js/health-ui.js`
  — exames, indicadores, remédios e lembretes de dose, ver seção "Saúde".
- `js/line-chart.js` (`pdmLineChart`) — gráfico de linha valor × data, usado pelo
  peso e pelos indicadores. Gráfico novo desse tipo usa ele, não outro SVG.
- `js/projects-data.js` (`window.PdmProjects`) + `js/study-plans.js` (modelos de
  plano) + `js/projects-ui.js` — tarefas, listas, projetos e planos de estudo,
  ver seção própria. `js/workouts-data.js` (`window.PdmWorkouts`) +
  `js/workouts-ui.js` — treinos, ver seção própria.
- `js/habits-missions-ui.js` — render + formulários + modais de Hábitos &
  Missões, expõe várias `window.pdmXxx` (mesma convenção do script legado).
- `js/goals-ui.js` — render + formulário + detalhe de Objetivos, mesma
  convenção. Os helpers de formulário genéricos (`field`, `buildSegmented`,
  `statTile`, `captureFormValues`/`restoreFormValues`) moraram pra
  `js/utils.js` justamente pra serem compartilhados entre este arquivo e
  `habits-missions-ui.js` — qualquer módulo de UI novo deve reusá-los, não
  redefini-los.
- `js/gcal.js` — integração unidirecional com Google Agenda (ver seção
  própria abaixo), expõe `window.PdmGCal`. `js/gcal-ui.js` — status/botões
  na Agenda, mesma convenção `window.pdmXxx`.
- `js/reminders.js` — lembretes best-effort de missões e tarefas, expõe
  `window.PdmReminders`. Só dispara com o app aberto (ver limitação abaixo). A
  notificação sai pelo service worker (`reg.showNotification`): o Chrome do
  Android recusa `new Notification()`, e por isso até a v40 nenhum lembrete
  tocava lá.
- `js/day-summary.js` (`window.PdmDaySummary`) — resumo do dia na tela de bloqueio
  e atalhos do ícone, ver seção própria.
- `js/merge.js` — junta duas versões do mesmo dado sem perder nenhuma
  (`window.PdmMerge`, funções puras), usado por `sync.js` e `window.storage`.
- `js/sync.js` — sincronização em nuvem OPCIONAL via Firebase (ver seção
  "Sincronização em nuvem" abaixo), expõe `window.PdmSync`. `js/sync-ui.js`
  — painel/modal na view `config`, mesma convenção `window.pdmXxx`.
- `window.PdmCore` — ponte definida no script legado (dentro de `index.html`),
  hoje só expõe `toast()` pros módulos externos dispararem o toast genérico
  de erro. XP/nível/streak não vivem mais aqui — são responsabilidade de
  `window.PdmGamification` (ver seção "Gamificação" abaixo).
- `window.storage` — shim que grava em `localStorage` do navegador (bloco de
  script logo após `<body>`). Formato: `get(key)` retorna `{value}` ou `null`;
  `set(key, value)` grava string, e também dispara `PdmSync.pushKey()`
  (melhor esforço, no-op se a sincronização não estiver configurada).
- **Por padrão o progresso não sincroniza entre dispositivos** — isso só
  muda se o usuário configurar a sincronização opcional (`js/sync.js`, ver
  seção própria). Qualquer OUTRA feature nova que precise de mais do que
  isso (IA que precise rodar server-side, etc.) continua sendo uma decisão
  arquitetural real — pare e comunique antes de introduzir mais backend, não
  faça isso silenciosamente no meio de uma feature não relacionada.
- `manifest.json` + `sw.js` — PWA instalável (cache-first do app shell).
  Qualquer novo arquivo estático (JS, imagem, ícone) precisa entrar em
  `APP_SHELL` no `sw.js` e ter o `CACHE_NAME` incrementado na versão pra
  invalidar cache antigo, senão o usuário fica preso numa versão velha. Quando
  a versão nova assume, o app recarrega sozinho (`controllerchange`).
- `icons/` — ícones do PWA (gerados a partir do brasão dourado do app).
- `.github/workflows/pages.yml` — todo push neste branch publica
  automaticamente em https://liperios91.github.io/myjourney/ via GitHub Pages.
  Repositório é público (decisão consciente do usuário); dados do usuário
  nunca saem do navegador dele, então isso não expõe informação pessoal.

## Hábitos & Missões

Hábito = template recorrente, nunca tem status de conclusão. Missão = execução
real numa data, gerada de um hábito OU criada manualmente — só ela é concluída.

- `MISSIONS` guarda `scheduledDate` (imutável, data original gerada pela
  recorrência — evita duplicar missão se o usuário reagendar) separado de
  `date` (mutável, o que a agenda exibe). **Nunca gerar missão olhando `date`
  — sempre `scheduledDate`.**
- Estatísticas do hábito (`habit.stats`) são sempre recalculadas a partir das
  missões atuais (`PdmHM.computeHabitStats`) e persistidas depois de qualquer
  mutação — nunca editadas manualmente pelo usuário.
- "Excluir hábito" = soft delete (`archivedAt`), preserva histórico de missões
  já geradas. Missões futuras não tocadas pelo usuário são removidas (param de
  ser geradas); passadas/concluídas ficam.
- Editar campos estruturais do hábito (frequência, horário, prioridade, xp,
  datas) resincroniza missões futuras ainda não tocadas
  (`resyncFutureAutoMissions`) — o que o usuário já concluiu/cancelou/reagendou
  fica intacto.
- Lembretes (`js/reminders.js`) são **best-effort, só com o app aberto** —
  PWA sem backend não tem push notification real. Se pedirem lembrete
  confiável de verdade (app fechado), isso precisa de Web Push + servidor:
  pare e avise antes de implementar, é a mesma regra de "backend" acima.
- **Status `perdida`**: uma missão de um dia passado que nunca foi concluída
  nem cancelada custa o próprio XP dela (`PdmHM.processMissedMissions`,
  chamado uma vez a cada boot do app — sem backend/cron, é o mais perto que
  dá de "avaliar o fim do dia"). Idempotente: só processa missões ainda em
  `nao_iniciada`/`em_andamento`, então não penaliza duas vezes em boots
  seguintes. "Reabrir" uma missão perdida estorna a penalidade
  (`mission.xpPenaltyApplied`) e volta ela pra `nao_iniciada` — só depois
  disso dá pra concluir de novo (`completeMission` bloqueia `perdida`
  direto, força passar pelo reabrir); o toque rápido no checkbox da agenda
  faz reabrir+concluir num gesto só. Não mexe em streak (que já quebra
  sozinha, de forma preguiçosa, da próxima vez que uma missão for concluída
  depois do intervalo) nem em conquistas/contadores vitalícios já
  desbloqueados.
- **Navegação da Agenda por faixa de 7 dias** (`.pdm-week-strip`,
  `pdmRenderAgenda()` em `habits-missions-ui.js`): substituiu o nav de
  seta-anterior/seta-próxima em torno de um único dia — mostra a semana
  (segunda a domingo, `weekStartMonday()`) inteira, toque num dia salta
  direto pra ele, as setas agora deslocam a SEMANA inteira
  (`pdmAgendaShiftWeek`, não mais dia a dia). Cada célula mostra um ponto
  (`.pdm-week-day-dot`) se aquele dia já tem alguma missão gerada. Um botão
  "Hoje" (`#pdmAgendaTodayBtn`) aparece só quando o dia selecionado não é
  hoje. Reorganização pedida com uma referência visual externa (Behance) —
  a estrutura foi adaptada, não o visual. As setas ficam na linha da data,
  não ao lado dos dias, pra cada dia ter largura de toque. `.pdm-agenda-nav`/`.pdm-agenda-date`
  (seta única + data) continuam existindo, usados pela Dieta — não remover.

## Objetivos (camada estratégica)

Hierarquia: **Objetivo → Hábito → Missão → Execução.** É a estrutura
principal da aplicação — qualquer feature nova que envolva "propósito",
"progresso" ou "por que o usuário está fazendo isso" deve se apoiar nela em
vez de criar um conceito paralelo.

- Um hábito tem no máximo um objetivo (`habit.goalId`). Missões geradas por
  hábito herdam o `goalId` automaticamente no momento da geração (snapshot,
  igual já acontece com `category`/`color`/`icon` — editar o hábito depois
  não reescreve missões passadas, só resincroniza as futuras não tocadas).
  Missões manuais podem, opcionalmente, se vincular direto a um objetivo
  (`mfGoalId` no formulário).
- **Categorias de Objetivo são uma taxonomia própria** (`GOAL_CATEGORIES`,
  padrão + personalizadas pelo usuário, em `mestre-goal-categories`) —
  **não confundir com as Habilidades** (`PdmGamification.getSkills()`,
  padrão + personalizadas, usada por hábito/missão pra XP de skill). São
  conceitos diferentes que coincidem só parcialmente no nome ("Saúde" existe
  nas duas listas, são chaves separadas).
- "Excluir objetivo" = arquivar (`archivedAt`, preserva o objetivo e seu
  histórico de evolução) **+** `PdmHM.unlinkGoal()` (limpa `goalId` de todo
  hábito/missão vinculado). Isso deixa hábitos "órfãos" de propósito — a UI
  mostra "Sem objetivo vinculado" e deixa o usuário reatribuir editando o
  hábito; não há cascata de exclusão.
- Progresso (`PdmGoals.computeGoalProgress`): se o objetivo tem meta numérica
  (`hasNumericGoal`), é `(atual − inicial) / (alvo − inicial)` — funciona
  igual pra metas que sobem (economizar) ou que descem (perder peso), não
  precisa de lógica separada pros dois casos. Sem meta numérica, cai pra
  "% de missões vinculadas concluídas" (execução). "Valor atual" vem sempre
  do registro mais recente do histórico de evolução (`goal.history`), não de
  um campo solto — se não houver nenhum registro ainda, usa o valor inicial.
- Arquitetura pensada pra caber, sem refatoração grande, features futuras já
  cogitadas (dashboard de objetivos, Disciplina Score por objetivo,
  recomendações de IA, estatísticas, conquistas, Google Agenda): as funções
  de progresso/estatística são puras (recebem o objetivo, devolvem números),
  o módulo só lê de `PdmHM` por uma interface pequena e explícita
  (`listHabitsByGoal`/`listMissionsByGoal`/`unlinkGoal`), e cada objetivo já
  carrega tudo que uma futura tela de dashboard precisaria agregar. Nenhuma
  dessas features foi implementada agora — só a base pra elas não exigirem
  reescrever o modelo de dados depois.

## Gamificação

`js/gamification-data.js` (`window.PdmGamification`) + `js/gamification-ui.js`.
Camada **completamente desacoplada** de Objetivos/Hábitos/Missões: eles só a
chamam pra informar que uma ação aconteceu (`recordMissionCompleted`,
`recordHabitCreated`, `recordGoalCompleted`, `recordMissionMissed` e seus
reversos `revert*`) — nunca leem nem gravam XP/streak/nível diretamente.
`PdmGamification` não depende de `PdmHM`/`PdmGoals` (sentido único, mesma
regra de `PdmGoals` → `PdmHM`): tudo que ela precisa pra decidir (categoria
da missão, se é oriunda de hábito, se o dia inteiro foi resolvido) é passado
pelo chamador como parâmetro, nunca buscado de volta nos outros módulos.

- **XP** é configurável por tipo de ação: missão/hábito usam o próprio
  `mission.xp`/`habit.xp` (cadastro, positivo ao concluir, negativo — o
  mesmo valor — se virar `perdida`, ver seção "Hábitos & Missões"); as
  demais ações vivem centralizadas em `XP_RULES` no topo do arquivo
  (`goalCompleted`, `dailyPlanCompleted`, `skillLevelUp`, `taskCompleted`,
  `workoutCompleted`). Concluir uma
  missão soma XP tanto ao total geral quanto à habilidade da categoria dela
  (`STATE.skills[categoria]`) — é assim que "o XP contribui pro nível geral
  e pra habilidade correspondente" sem precisar de lógica duplicada. Nem
  XP nem skill XP descem abaixo de 0 (clamp), então uma sequência de perdas
  não deixa o total negativo.
- **Nível do usuário = o próprio Battle Pass**: não existem duas progressões
  paralelas. `TIERS`/`NAMED_TIERS` (27 tiers, 9 com nome) moraram pra cá
  (antes viviam soltos no script legado); `getLevelInfo(xp)` acha o tier
  nomeado atual/próximo e é usado tanto pro "Nível geral" da Home quanto pro
  Battle Pass da view `pass`. Subir de tier nomeado dispara a animação de
  level up; cruzar qualquer um dos 27 tiers (nomeado ou não) conta como
  "novos prêmios do Battle Pass desbloqueados", porque todo tier tem
  recompensas mesmo sem nome.
- **Habilidades são uma taxonomia própria e editável** (`PdmGamification`
  gerencia `SKILLS`, padrão + personalizadas pelo usuário, em
  `mestre-skills` — mesmo padrão de `GOAL_CATEGORIES` em `js/goals-data.js`).
  As 3 padrão (`saude`/`hobbies`/`trabalho`) preservam essas keys de
  propósito (é nelas que o XP histórico já vive) e não podem ser arquivadas,
  só renomeadas/reiconadas; habilidades personalizadas podem. "Excluir" uma
  habilidade personalizada = arquivar (`archivedAt`), preserva o XP já
  acumulado nela e só some do seletor de hábito/missão daí pra frente — um
  hábito/missão antigo que já apontava pra ela continua mostrando o nome
  normalmente (`getSkillMeta` busca em todas, arquivadas ou não). Nível de
  habilidade é só uma função pura do XP acumulado nela (`skillLevel`); ao
  cruzar um nível a habilidade concede um bônus fixo (`XP_RULES.skillLevelUp`)
  que soma no XP geral (não recursivamente na própria habilidade, senão
  looparia). Editar/criar habilidade é `js/gamification-ui.js`
  (`pdmOpenSkillForm`), reaproveitando os mesmos pickers de ícone/cor de
  hábito e objetivo.
- **Sequência (streak)** guarda `count` (atual), `best` (recorde) e
  `totalActiveDays` (total histórico de dias que já bateram o critério
  mínimo, mesmo com sequências quebradas no meio — métrica distinta de
  `best`). Critério mínimo pra contar o dia: concluir ao menos uma missão
  (`registerStreakDay`, chamado de dentro de `recordMissionCompleted`).
- **Conquistas** (`ACHIEVEMENT_DEFS`) são condições puras avaliadas contra o
  estado atual a cada evento (`evaluateAchievements`) — uma vez desbloqueada
  fica permanente (guardada com a data), mesmo que a ação que a desbloqueou
  seja desfeita depois (reabrir uma missão não tira a conquista de "100
  missões concluídas", por exemplo — só o XP pontual é estornado).
  Contadores vitalícios (`lifetime.*`) por isso só crescem, nunca diminuem.
- **Reversão de XP** (reabrir/excluir missão, ou tirar um objetivo do status
  "concluído") estorna o XP daquela ação específica (`revertMissionCompletion`/
  `revertGoalCompletion`), mas não mexe em streak, contadores vitalícios ou
  conquistas já desbloqueadas — mesma lógica de antes desta camada existir,
  só que agora centralizada.
- **Dedup de XP**: cada mission só pode gerar um evento de XP (`mission.xpAwarded`
  bloqueia reconclusão) e cada Objetivo só concede o XP de "concluído" uma vez
  (`goal.xpAwarded`, verificado pela transição de status em `PdmGoals.updateGoal`
  — só dispara ao cruzar a fronteira "não concluído → concluído", e estorna ao
  cruzar de volta).
- **Feedback visual** (`js/gamification-ui.js`) é sempre discreto e não
  bloqueia a interação: uma fila de toasts sequenciais (`queueFeedback`) pra
  não sobrepor múltiplos eventos da mesma ação (XP + conquista + evolução de
  habilidade, por exemplo), mais uma animação leve só pra subida de nível
  (`#pdmLevelUpOverlay`, `pointer-events:none`, some sozinha). Qualquer
  handler que chame uma ação de gamificação repassa o resultado retornado
  pra `window.pdmShowGamificationFeedback(result, opts)` — só esse arquivo
  decide o que virou toast, o que virou conquista, etc.
- **Migração**: na primeira execução desta camada, `mestre-gamification` não
  existe ainda — `PdmGamification.init()` migra `totalXP`/`skills`/`streak`
  do antigo `STATE` do script legado (chave `mestre-state`, hoje removida do
  script legado — Projeto Zero, a única coisa que ainda vivia lá, foi
  descontinuado) uma única vez, pra quem já usava o app antes desta camada
  existir não perder progresso.

## Home (tela principal)

`js/home-ui.js` (expõe só `window.pdmRenderHome`) é **puramente
apresentacional** — nenhuma regra de negócio própria, nenhum estado próprio.
Ela só lê dos módulos existentes (`PdmHM`, `PdmGoals`, `PdmGamification`) e
monta a tela; toda ação (concluir, reagendar, criar hábito/missão/objetivo)
delega pros handlers que já existem nos outros módulos.

- Reaproveita componentes de linha já existentes em vez de recriar: `window.
  pdmMissionRowHtml(m, {highlight})` (de `habits-missions-ui.js`) e `window.
  pdmGoalRowHtml(g)` (de `goals-ui.js`) — ambos exportados especificamente
  pra isso. Se o visual de uma linha de missão/objetivo mudar, muda num
  lugar só e reflete em todo canto (Home, Agenda, Objetivos).
- **Atualização automática**: não existe listener/observer — `pdmRenderHome()`
  só entra na função `renderAll()` do script legado (chamada depois de toda
  mutação no app) e no `pdmGoto('home')`. Se um módulo novo passar a mutar
  dados, garanta que ele chama `window.pdmRenderAll()` no fim (padrão já
  seguido por todos os handlers existentes) — a Home atualiza de graça.
  Não crie um mecanismo de atualização paralelo pra Home.
  Se um cálculo genuinamente pertencer a outro domínio (ex: "essa missão
  está atrasada"), implemente-o como função pura exportada do módulo dono,
  não direto dentro de `home-ui.js`.
- "Próxima missão" ganha um badge dourado (`pdm-mission-next-badge`) inline
  na própria linha, não uma fita sobreposta (`::before` com offset negativo)
  — `.pdm-mission` tem `clip-path`, que corta qualquer pseudo-elemento seu
  que tente desenhar fora da própria caixa. Se precisar de um badge/fita
  "flutuando" sobre um elemento com `clip-path`, ele precisa ser um elemento
  real fora da árvore clipada (como `.pdm-pass-ribbon`, cujo pai não usa
  `clip-path`), não um pseudo-elemento do próprio elemento clipado.
- O antigo streak "global" (`STATE.streak`) ganhou `best` (melhor sequência
  histórica, atualizado em `registerStreakDay()`) — a Home é quem pediu esse
  dado; hábitos individuais já tinham `stats.bestStreak` próprio, não confundir
  os dois.
- Estado vazio (`#pdmHomeEmptyState` vs `#pdmHomeContent`) dispara quando não
  há objetivo ativo **e** nenhum hábito **e** nenhuma missão hoje. Cobre tanto
  "tudo foi arquivado" quanto o instante entre o boot e o Onboarding Inicial
  criar o primeiro dado real (ver seção própria abaixo) — numa instalação
  nova, a Home já renderiza esse estado vazio por baixo do overlay do
  onboarding, então se o usuário pular ele encontra uma Home coerente, não
  quebrada. Usuários que já resolveram o onboarding (concluído/pulado) ou
  foram migrados silenciosamente continuam recebendo os hábitos padrão
  semeados automaticamente no primeiro uso (ver `PdmHM.init`), então esse
  estado vazio continua raro pra eles.
- **O topo é um pôster** (`.pdm-poster-hero`, pedido do usuário com referências de
  Persona 5): o personagem ajeitando os óculos em alta (`art/poster-*.webp`, duas
  camadas como as poses, mais o contorno recortado em SVG `AURA` e o fundo
  `art/estrelas.webp` usado como máscara), a data como calendário recortado, a
  contagem do objetivo principal, a
  placa do nível e o resumo do dia. Texto só em recorte preto ou branco, porque a
  cor de fundo é a que a pessoa escolher.
- **O pôster é uma cena viva** (`js/scene.js`, `window.PdmScene`): casaco ao vento
  das 6h às 12h, o retrato dos óculos das 12h às 20h, sentado com a lua até as 6h, e
  comemorando com o dia completo, que ganha de todas (`data-scene` no pôster). São as
  cenas do papel de parede do APK, com a mesma regra de noite e dia completo
  (`Plan.java`): mudou lá, mude aqui. O retrato dos óculos foi pedido dele, não tire.
  Os quadros ficam em `art/cena-*.bin` (`.claude/tools/monta-cenas.py`), num cache
  próprio do `sw.js` (`SCENES`) pra baixar uma vez só; trocou um deles, suba o número
  do cache. Só anima à vista, a 12 quadros por segundo, e sem o arquivo fica o retrato. Por isso o menu do PC fica sem personagem na Home (`VIEW_POSES.home`).
- **Ranks** (`.pdm-ranks`): as 4 habilidades com mais XP. A sequência mora na placa,
  e não existe mais foto de perfil (tirada a pedido dele; o rosto do cabeçalho é
  sempre o personagem). A chave `mestre-profile-photo` segue nas listas de nuvem e
  backup só pra "Começar do zero" apagar a de quem já tinha.
- **Objetivo principal** (`currentMain` em `home-ui.js`): a contagem do pôster é o
  objetivo, projeto ou plano que a pessoa escolher tocando nela
  (`#pdmMainGoalModal`); sem escolha, o prazo mais próximo. Sem data mostra o
  percentual. A marca é `item.main = {on, at}` no próprio item (`markMain`) e, na
  junção entre aparelhos, vale o `at` mais novo (`withMain`).
- O painel "Frase do dia" (`#pdmQuoteText`/`#pdmQuoteAuthor`, renderizado por
  `renderQuote()` no script legado) mora no fim da Home — saiu do Passe pra
  cá, pedido explícito do usuário. Continua sendo os mesmos IDs/função de
  sempre, só mudou de view.
- **Ações rápidas (Missão/Hábito/Objetivo) viraram um FAB** (`.pdm-fab`,
  mesmo padrão já usado em Agenda/Dieta) que abre `#pdmHomeQuickCreateModal`
  — pedido de reorganizar o mobile inspirado num app de referência (Behance),
  mas mantendo a identidade visual do app (cantos cortados via `clip-path`,
  paleta escura/dourado-roxo, Anton/Oswald/Space Mono — **não** foi adotado o
  visual arredondado/claro da referência, só a estrutura). A antiga fileira
  de 3 botões fixos no topo saiu; as mesmas 3 ações continuam existindo, só
  que atrás do FAB, reduzindo o que aparece "sempre visível" na tela.

## Onboarding Inicial

`js/onboarding-data.js` (`window.PdmOnboarding`) + `js/onboarding-ui.js`.
Overlay full-screen próprio (`#pdmOnboardingOverlay`, z-index abaixo dos
modais), não uma view `data-view` — bloqueia toda a navegação enquanto
ativo. Camada de **ativação e orientação só**, nunca dona de regra: cada
criação real (Objetivo/Habilidade/Hábito) chama exatamente a mesma função
que os formulários normais usam (`PdmGoals.createGoal`,
`PdmGamification.createSkill`, `PdmHM.createHabit`) — não existe um segundo
sistema de XP/Battle Pass/Habilidades/Objetivos/Hábitos/Missões pro
onboarding, só um passo a passo guiado sobre os já existentes.

- **Ensina fazendo**: 7 passos (Boas-vindas → Como o sistema funciona →
  Objetivo → Habilidades → Hábito → Home/Gamificação/Habilidades/
  Estatísticas → Resumo e finalização), cada criação é dado real persistido
  na hora — não há um modo "preview"/rascunho que precise ser confirmado no
  fim. O passo de Resumo reabre os modais REAIS de edição
  (`pdmOpenGoalForm`/`pdmOpenHabitForm`) por cima do overlay pra "permitir
  editar antes de finalizar" sem duplicar esses formulários — é por isso que
  o overlay usa `z-index` abaixo de `.pdm-modal-bg`.
- **Campos do objetivo divergem de propósito do formulário completo de
  Objetivos**: a spec do onboarding pede descrição opcional e não pede
  categoria explícita (deriva de qual sugestão foi tocada,
  `GOAL_CATEGORY_APPEARANCE`), enquanto o formulário normal de Objetivos
  exige descrição. Por isso o onboarding NÃO reabre `pdmOpenGoalForm` nesse
  passo — chama `PdmGoals.createGoal()` direto com um formulário próprio,
  mais enxuto, mesma função de criação, validação diferente porque o
  contexto (primeira experiência, fricção mínima) é genuinamente diferente
  do formulário de "gerenciar objetivos" do dia a dia.
- **Sugestões nunca travam o usuário numa habilidade duplicada**:
  `suggestSkillsForCategory()` casa o nome sugerido (ex: "Trabalho",
  "Liderança") contra as habilidades já ativas por nome (case-insensitive)
  antes de sugerir criar uma nova — clicar em "Trabalho" na sugestão aponta
  pra habilidade padrão já existente, nunca cria uma segunda com o mesmo
  nome. Toda sugestão (objetivo/habilidade/hábito) é só um ponto de partida
  editável, nunca prescritiva.
- **Primeira missão é sempre real ou honestamente ausente**: `PdmHM.
  createHabit()` já chama `ensureMissionsForDate(hoje)` internamente (mesmo
  comportamento de sempre) — se o hábito criado ocorre hoje pela frequência
  escolhida, a missão de hoje aparece de verdade no passo de Resumo
  (reaproveitando `window.pdmMissionRowHtml`, mesma linha da Agenda/Home);
  se não ocorre hoje (ex: hábito de "dias de semana" criado num sábado), o
  Resumo explica que a missão será gerada no próximo dia certo — nunca
  inventa uma missão fictícia só pra preencher a tela.
- **Onboarding pausa a semeadura legada, não a substitui**: `PdmHM.init()`
  sempre semeava 5 hábitos fixos (`seedDefaultHabits`, migração antiga do
  sistema fixo de missões pra hábitos reais — ver "Hábitos & Missões") toda
  vez que via `HABITS.length === 0`. Isso duplicaria/confundiria a proposta
  do onboarding pra uma instalação genuinamente nova (usuário criaria o
  PRÓPRIO primeiro hábito, mas já teria 5 hábitos de exemplo lá). Agora
  `init()` só semeia quando `PdmOnboarding.isResolved()` já é `true`
  (usuário migrado/concluiu/pulou) — instalação nova e onboarding ainda
  pendente pula a semeadura e deixa o onboarding (ou o estado vazio da Home,
  se o usuário pular) cuidar disso. `PdmHM.resetAll()` ("Zerar todo o
  progresso") **não muda** — continua sempre semeando os hábitos padrão,
  comportamento explícito já prometido no texto do botão, sem relação com
  onboarding.
- **Migração silenciosa, uma única vez, nunca reavaliada depois**: no
  primeiro boot em que a chave `mestre-onboarding` ainda não existe,
  `PdmOnboarding.init()` olha `mestre-habits`/`mestre-goals`/
  `mestre-gamification` direto no `localStorage` (antes de qualquer módulo
  rodar `init()`) — se algum já tiver dado real, marca `completed: true` sem
  nunca exibir nada, preservando a experiência de quem já usava o app antes
  desta feature existir. **Crítico**: essa checagem só roda quando a chave
  `mestre-onboarding` está totalmente ausente — depois da primeira vez, o
  estado salvo é sempre a fonte da verdade. Sem essa trava, um onboarding
  em andamento que já criou um Objetivo de verdade seria confundido com
  "usuário antigo" no próximo recarregamento (o próprio objetivo criado
  pelo onboarding faria a checagem devolver `true`) e perderia o progresso
  do wizard — bug real encontrado e corrigido durante o teste desta feature.
- **Retomar = estado persistido, sair = de graça**: cada transição de passo
  chama `PdmOnboarding.setStep()` (grava no `window.storage`, sincroniza
  como qualquer outra chave real). Fechar a aba/recarregar no meio do
  processo não perde nada — o próximo boot reabre o overlay exatamente no
  passo salvo, com os dados já criados intactos (não recriados). Não existe
  um botão de "pausar" — sair é só não interagir mais; "Pular onboarding"
  (presente do passo 1 ao 6) é a única ação que marca `skipped: true` e
  encerra em definitivo.
- **Pular nunca cria dado fictício**: `pdmOnbSkip()` só marca `skipped` e
  fecha o overlay — o que já tinha sido criado de verdade nos passos
  anteriores permanece (é dado real do usuário, não algo a desfazer), e
  nada é inventado pra "completar" o que faltou.
- **Painel "Ajuda" em Configurações** (`#pdmOnboardingHelpStatus`,
  `pdmRenderOnboardingHelp()`, chamado em `pdmRenderConfig()`): mostra
  "Continuar onboarding" (ainda em andamento) ou "Refazer onboarding"
  (já concluído/pulado). Refazer chama `PdmOnboarding.restart()`, que só
  reseta o estado do WIZARD — nunca apaga o objetivo/habilidades/hábitos já
  criados de verdade — permitindo tanto retomar quanto usar o mesmo fluxo
  guiado pra criar um novo Objetivo→Habilidade→Hábito mais tarde.
- **Sem XP/recompensa por completar o onboarding em si** — cada ação real
  (criar hábito, concluir a missão gerada) já concede o XP normal de sempre
  via `PdmGamification` pelas mesmas regras de qualquer outro dia; o
  onboarding não soma nada por cima disso.
- **Uso Digital não aparece** no passo de Gamificação/Estatísticas do
  onboarding — a spec pede mostrar isso só "caso a funcionalidade esteja
  disponível", e ela não está (ver seção "Uso Digital (Android)" acima).

## Google Agenda (integração unidirecional)

`js/gcal.js` (`window.PdmGCal`) + `js/gcal-ui.js`. Status/ações do dia a dia
vivem no header da view `quests` (`#pdmGCalStatus`, populado por
`pdmRenderGCalStatus()`), e cada missão ganha um botão de envio individual
(`buildMissionActionsHtml` em `habits-missions-ui.js`). A gestão da
credencial em si (configurar/trocar/remover o Client ID) tem painel próprio
na view `config` (`#pdmGCalConfigStatus`, `pdmRenderGCalConfigStatus()`) —
ver "Configurações (gestão de chaves de API)".

- **Só EMPURRA** (app → Google): cria/atualiza evento por missão via
  `POST`/`PATCH` em `/calendars/primary/events`. Não traz de volta edições
  feitas direto no Google Agenda — sincronização bidirecional de verdade
  exigiria webhooks (push notifications da API do Google), e isso precisa
  de um endpoint de servidor pra receber a notificação. Sem backend (ver
  "Estado real da arquitetura" acima), não dá — se pedirem isso, é a mesma
  regra: parar e comunicar antes, não implementar silenciosamente.
- Autenticação via **Google Identity Services (GIS)**, fluxo de "cliente
  público"/SPA: token de acesso obtido direto no navegador, sem client
  secret e sem servidor. O **Client ID não é segredo** (é seguro expor no
  código/repo público) — só o client secret seria, e este fluxo não usa um.
  O usuário cola o próprio Client ID (criado no Google Cloud Console) em
  `#pdmGCalConfigModal`, guardado em `localStorage` (`mestre-gcal-client-id`).
- Token dura ~1h e vive só em memória (`accessToken` no closure de
  `gcal.js`), nunca em `localStorage` — sem backend não dá pra guardar
  refresh token com segurança. Cada sessão do navegador pode pedir login de
  novo (geralmente silencioso, se o usuário segue logado no Google).
- `mission.gcalEventId` (persistido via `PdmHM.setMissionGCalEventId`) é o
  vínculo missão↔evento: reenviar a mesma missão faz `PATCH` no evento
  existente em vez de duplicar; se o evento foi apagado direto no Google
  (404), cria um novo e substitui o id salvo.
- `sw.js` tem guarda de mesma origem no handler de `fetch` — pedidos pro
  GIS/Calendar API (terceiros) sempre vão direto pra rede, nunca passam
  pelo cache-first do app shell.

## Sincronização em nuvem (opcional)

`js/sync.js` (`window.PdmSync`) + `js/sync-ui.js`. Painel "Sincronização em
nuvem" na view `config` (`#pdmSyncStatus`, populado por `pdmRenderSyncStatus()`) +
`#pdmSyncConfigModal`. Único ponto do app que introduz "backend" de fato —
foi implementado só depois de perguntar ao usuário (ver regra em "Estado
real da arquitetura" acima) e ele escolher explicitamente essa opção em vez
de backup manual exportar/importar.

- **Continua sem backend próprio**: usa um projeto **Firebase gratuito do
  próprio usuário** (Auth + Firestore), criado por ele no Firebase Console —
  o app não tem servidor nenhum, só fala direto com a API do Firebase do
  navegador, mesmo modelo do Google Agenda. O usuário cola os 6 campos de
  config do Firebase (apiKey/authDomain/projectId/storageBucket/
  messagingSenderId/appId) em `#pdmSyncConfigModal`, guardados em
  `localStorage` (`mestre-sync-config`, mesmo tratamento de preferência de
  dispositivo do `mestre-gcal-client-id`).
- **SDK carregado sob demanda**: os 3 scripts do Firebase compat (`firebase-
  app-compat.js`/`firebase-auth-compat.js`/`firebase-firestore-compat.js`,
  via CDN `gstatic.com`) só são injetados quando a sincronização já está
  configurada (no boot) ou quando o usuário inicia a conexão — mesmo padrão
  do `loadGis()` em `gcal.js`. Quem não usa a feature não paga o custo
  (~150-300KB) de baixar esse SDK. É por isso que `js/sync.js` é script
  clássico (não `type="module"`) — teria que carregar depois do script
  legado (`defer` implícito de módulos), o que quebraria o `await
  window.PdmSync.init()` síncrono no boot.
- **Autenticação via Firebase Auth + provedor Google**, fluxo separado do
  Google Agenda (tokens/propósitos diferentes, sem relação entre si). Sessão
  persiste entre recarregamentos (padrão do próprio SDK), então normalmente
  reconecta sozinho ao abrir o app de novo.
- **Popup é o caminho principal em TODO ambiente; redirecionamento é saída
  de emergência** (`js/sync.js`). Não inverta isso: `signInWithPopup`
  devolve a credencial por `postMessage` entre as janelas e **não** depende
  de cookie/storage de terceiro, enquanto `signInWithRedirect` depende (a
  credencial fica guardada no domínio do handler e precisa ser lida na
  volta) — e é exatamente isso que os navegadores vêm bloqueando. Então
  nem o PWA instalado vai direto de redirecionamento: tenta popup primeiro.
  - `shouldFallbackToRedirect(code)` decide a emergência.
    `auth/popup-blocked`, `operation-not-supported-in-this-environment` e
    `web-storage-unsupported` caem pro redirecionamento em qualquer lugar.
    `popup-closed-by-user`/`cancelled-popup-request` caem **só no app
    instalado** (`isStandalone()`), onde normalmente querem dizer "a janela
    do popup se perdeu" e não "a pessoa desistiu" — no navegador comum
    insistir passaria por cima dela.
  - O redirecionamento é completado por `getRedirectResult()` dentro de
    `PdmSync.init()`. Isso funciona porque `init()` roda **antes** de
    `PdmGamification`/`PdmGoals`/`PdmHM`/`PdmOnboarding` no boot: o pull
    chega antes de qualquer módulo ler o `localStorage`, então ninguém vê
    onboarding por cima de progresso real.
  - `connect()` devolve `{ redirecting: true }` nesse caso, e as duas UIs
    (painel de Configurações e tela de recuperação) só avisam que o app
    está saindo — tratar como erro seria mentira, a página vai embora.
  - Isso importa mais do que parece: é o mesmo toque de "Entrar com Google"
    da tela de recuperação, ou seja, o caminho de volta dos dados depois de
    limpar o navegador.
- **O domínio publicado precisa estar autorizado no Firebase Auth**
  (Authentication → Settings → Authorized domains) e o provedor Google
  precisa estar habilitado — senão o login falha com `auth/unauthorized-domain`
  e nenhuma proteção de dado deste app funciona, porque tudo depende de
  conseguir entrar. É configuração do console do usuário, não do código.
- **O que sincroniza** (`PdmSync.SYNCED_KEYS`) são **duas listas com pesos
  diferentes**, e misturá-las quebra a proteção de dados:
  - `PROGRESS_KEYS` — progresso de verdade (`mestre-health-exams`,
    `mestre-health-meds`, `mestre-health-doses`, `mestre-habits`,
    `mestre-missions`, `mestre-projects`, `mestre-tasks`, `mestre-workouts`,
    `mestre-workout-sessions`, `mestre-goals`, `mestre-goal-categories`,
    `mestre-gamification`, `mestre-skills`, `mestre-profile-photo`,
    `mestre-monthly-photos`, `mestre-weights`, `mestre-waist`, `mestre-diet-entries`, `mestre-diet-goals`,
    `mestre-onboarding`). É isto que `dataWeight()` pesa e o que decide
    push/pull/conflito. Ao adicionar uma chave aqui, atualize também
    `DATA_KEYS` e `dataWeight()` em `js/backup.js` (ver "Proteção de dados").
  - `CREDENTIAL_KEYS` — `mestre-gemini-api-key` e `mestre-gcal-client-id`.
    **Viajam pela nuvem, mas pesam sempre ZERO.** Viajam porque, guardadas
    só no aparelho, tinham que ser recoladas em cada aparelho e de novo a
    cada limpeza do navegador — reclamação real do usuário. Vão pro
    Firestore **privado** dele (protegido por `request.auth.uid == userId`),
    nunca pro repositório, que é público. Pesam zero porque **não são
    progresso**: se pesassem, colar uma chave num aparelho recém-aberto o
    faria parecer "cheio" e o app abriria um conflito — ou uma
    sobrescrita — por causa de uma credencial. `weightOf()` em `js/sync.js`
    força esse zero, e elas **não entram
    em `DATA_KEYS`** (o backup em arquivo é mais fácil de compartilhar sem
    querer, e a ausência delas lá não perde progresso nenhum).
  - Por isso `PdmDietAI.setApiKey`/`PdmGCal.setClientId` gravam por
    `window.storage` (é ele que dispara `pushKey`), e **remover grava string
    vazia em vez de `removeItem`**: apagar só sumiria no aparelho atual e o
    boot seguinte baixaria a credencial da nuvem de volta.
  - **O que continua fora, de propósito**: `mestre-sync-config` (é a chave
    pra ALCANÇAR a nuvem — guardá-la lá seria circular; hoje tem a embutida
    de `js/sync-defaults.js` como caminho de volta), `mestre-theme` e
    `mestre-last-export` (preferência genuína de cada aparelho).
- **Modelo no Firestore**: `users/{uid}/data/{chave}` com
  `{ rev, value, updatedAt }`. `rev` é um id novo a cada gravação. Passando de
  300 mil caracteres (o limite do Firestore é 1 MiB por documento) vira
  `{ rev, chunks: n }` com os pedaços em `data/{chave}~{i}`, tudo na mesma
  transação. Documento sem `rev` é de versão antiga do app e continua lido.
  Nenhum outro módulo sabe disso: eles só usam `window.storage`.
- **Como sobe, como desce, como junta**: ver "Proteção de dados" abaixo. Não é
  tempo real (sem `onSnapshot`): sobe a cada mudança, desce no boot e ao voltar
  pro app depois de 5 min fora. Se a nuvem mudou com o app aberto, ele
  **recarrega** (`requestReload`, que espera modal/campo em uso) em vez de
  trocar o dado por baixo dos módulos, que têm cópia em memória.
- `sw.js` tem a mesma guarda de mesma origem do Google Agenda — pedidos pro
  Firebase (terceiro) sempre vão direto pra rede, nunca passam pelo
  cache-first do app shell.

## Proteção de dados (backup + blindagem da sincronização)

`js/backup.js` (`window.PdmBackup`) + `js/backup-ui.js`. Painel "Seus dados"
na view `config`. **Nasceu de uma perda de dados real**, e entender essa
perda é obrigatório antes de mexer em qualquer coisa de persistência:

> O usuário limpou o histórico do navegador. Isso apagou o `localStorage`
> inteiro — inclusive a flag `mestre-sync-first-done`. No boot seguinte, a
> v1 da sincronização viu "sem flag" e concluiu "sou o primeiro aparelho
> dessa conta", então rodou `pushAll()` e **empurrou o estado vazio por cima
> da nuvem boa**. O outro aparelho abriu depois, fez pull, e baixou o vazio.
> Perda total nos dois. Ou seja: **perder o dado local promovia o aparelho a
> fonte da verdade.**

**Segunda rodada do mesmo problema**: a primeira correção salvou a nuvem,
mas o usuário apontou o buraco que sobrou — *a chave pra alcançar a nuvem
(os 6 campos de config do Firebase) também morava no `localStorage`*, ou
seja, era apagada junto. Depois de limpar, o app abria em branco e **nem
sabia onde procurar** os dados que continuavam salvos; o usuário teria que
redigitar 6 campos que provavelmente não tem guardados. Pior: o Onboarding
disparava e o levava a criar um objetivo novo com o progresso real parado na
nuvem. Por isso:

- **Config embutida no app** (`js/sync-defaults.js`). A config web do
  Firebase **não é segredo** — ela identifica o projeto, não autoriza nada;
  quem protege é a Regra de Segurança do Firestore (`request.auth.uid ==
  userId`), documentada naquele arquivo. O que o usuário salvar no aparelho
  tem prioridade (`getStoredConfig`), mas a embutida garante que sempre
  exista caminho de volta. Depois de limpar tudo: abrir → **um toque em
  "Entrar com Google"** → restaura sozinho. Um toque é o mínimo inevitável,
  porque a sessão do Google também é apagada na limpeza.
- **Tela de recuperação com prioridade sobre o Onboarding**
  (`#pdmRecoveryModal`, `PdmSync.shouldOfferRecovery()`): dispara quando o
  app tem config e o aparelho está sem dado nenhum. A ordem no boot é
  **conflito → recuperação → onboarding**, e essa ordem importa: inverter
  faz o usuário recém-limpo criar dado novo em vez de recuperar o antigo.

**Terceira rodada (dezembro/2026)**: antes de o usuário passar a usar "a
sério", uma releitura provou em teste mais quatro perdas silenciosas: o que era
feito sem internet sumia ao reabrir online (a nuvem antiga sobrescrevia); um PC
aberto apagava o que o celular lançou; passar de 1 MiB parava de salvar sem
avisar; e sem internet o app nem abria. A tela dizia "salvando automaticamente"
durante tudo isso. Daí a **regra de ouro: o que a pessoa registrou neste
aparelho nunca é descartado em silêncio, e a tela só diz "salvo" quando o
servidor confirmou.**

Como funciona (`js/sync.js` + `js/merge.js`):

- **`mestre-sync-state`** (só do aparelho) guarda por chave a **base**: a `rev`
  da nuvem vista por último e o hash dela. "Falta subir?" é sempre recalculado
  comparando o dado atual com a base. Não existe marca de "pendente" separada
  que possa sair de sincronia.
- **Subir é transação**: só grava se a nuvem ainda está na `rev` conhecida. Se
  outro aparelho gravou antes, não sobrescreve: recarrega e junta. O id do
  envio é anotado ANTES (`ps`), pra uma confirmação perdida ser reconhecida
  como nossa e não somar XP duas vezes.
- **Junção de três pontas** (`PdmMerge.merge`, funções puras): compara os dois
  lados com a base, item por item. Só um mexeu, vale ele; sumiu de um e o outro
  não mexeu, é exclusão; os dois mexeram, regra por tipo (missão concluída vence
  perdida, e tarefa feita vence aberta; projeto une etapas, simulados e erros;
  treino fica com o exercício de mais séries feitas; objetivo une o histórico; XP, contadores e sequência **somam o que
  cada lado ganhou desde a base**). Sem base, é união pura. Acontece só no boot,
  antes de qualquer módulo ler os dados (`reconcile`, síncrona de propósito).
- **Erro de leitura nunca é "nuvem vazia"** (`readCloud` é tudo ou erro). Sem
  resposta em 8s o app abre com o que há no aparelho e tenta depois.
- **Quem decide na dúvida é a pessoa**: aparelho novo com dado dos dois lados,
  ou resultado que encolheria o aparelho pela metade, abre `#pdmSyncConflictModal`
  (Juntar os dois / só este / só a nuvem). Uma chave que esvaziou sozinha não
  sobe e vira pergunta na Home (`resolveBlocked`). Exclusão pedida passa por
  `allowDestructive()`, fechada com `endDestructive()` logo em seguida.
- **Pontos de restauração** ("Voltar no tempo", `users/{uid}/points` +
  `point_parts`): um por dia de uso, e mais um antes de qualquer exclusão
  subir, de restaurar, de resolver conflito e de "Começar do zero". Ficam os 10
  últimos e um por dia dos últimos 30. É o que protege de apagar sem querer e
  de defeito do próprio app, que a sincronização espalharia fielmente. Sem
  fotos (grandes e raras de mudar), e a tela diz isso.
- **Aviso na Home** (`#pdmCloudAlert`): só quando há algo a fazer (nunca entrou,
  sessão expirou, falta escolher, mais de 24h sem subir). Estar sem internet
  não é motivo de aviso.
- **App e aba abertos juntos** dividem o `localStorage`: `window.storage.set`
  junta se o outro gravou depois da nossa última leitura.
- **Backup em arquivo** segue existindo como rede extra (`exportToFile`,
  `validateBackup`, `applyBackup`, que é tudo-ou-nada). Restaurar recarrega.

**Mexeu em `sync.js`, `merge.js`, `backup.js` ou no boot? Rode a bateria:**
`node .claude/tools/sync/bateria.js` (servidor local na 8765; aceita números
de cenário, ex. `1,7,17`). Ela usa um Firestore falso com latência, queda de
rede, limite de 1 MiB e concorrência. O login e o servidor reais do Firebase
não são alcançáveis do sandbox: isso só se confirma no aparelho do usuário.

**"Começar do zero" (apagar tudo e recomeçar)** — `#pdmFreshStartModal`,
`pdmOpenFreshStart`/`pdmFreshStartConfirm` em `js/backup-ui.js`,
`PdmBackup.wipeLocal()` + `PdmSync.wipeCloud()`. Mora no painel "Seus dados"
da view `config`, **não** no Perfil, porque é a ação que também apaga a
cópia na nuvem — e nuvem/backup são o domínio desse painel.

- **Não confundir com "Zerar todo o progresso"** (view `perfil`), que apaga
  XP/hábitos/missões/objetivos e **preserva dieta, fotos, treinos, saúde,
  projetos e tarefas de propósito**.
  "Começar do zero" apaga tudo: dieta, fotos, estado do onboarding e a
  nuvem. São duas ações distintas porque resolvem necessidades distintas; o
  texto de cada uma diz exatamente o que faz, pra ninguém escolher no escuro.
  Se um dia só uma sobrar, é decisão de produto — não unifique de forma
  silenciosa.
- **A ordem é nuvem primeiro, aparelho depois, e isso não é detalhe.** Se o
  aparelho fosse limpo antes e a nuvem falhasse, o boot seguinte veria
  "local vazio + nuvem cheia" e baixaria tudo de volta — o usuário teria
  pedido pra apagar e nada seria apagado. Falhando a nuvem, o fluxo
  **aborta sem tocar em nada** e avisa (cenário coberto por teste).
- **`mestre-fresh-start`** é um marcador de aparelho (fora de `SYNCED_KEYS`
  e de `DATA_KEYS`, como `mestre-last-export`), escrito depois da limpeza e
  **consumido uma única vez** no boot seguinte (`consumeFreshStart()`,
  chamado em `index.html`). Sem ele, o aparelho recém-limpo cairia na tela
  de recuperação oferecendo restaurar justamente o que acabou de ser
  apagado. Consumir uma vez só importa: o aparelho vazio tem que voltar a
  oferecer recuperação nos boots seguintes.
- **O que sobrevive**: tema, config da sincronização e as credenciais
  (`CREDENTIAL_KEYS`). É recomeço de progresso, não castigo — obrigar a
  reconfigurar as integrações não tem nada a ver com o que foi pedido.
- Depois de apagar o app **recarrega** (mesma razão de restaurar backup) e,
  sem `mestre-onboarding`, o Onboarding Inicial assume e guia o recomeço.
- Um ponto de restauração é criado antes, e a marca `data/__wipe` avisa os
  outros aparelhos que o sumiço foi de propósito (senão eles devolveriam
  tudo). O histórico antigo (`users/{uid}/history/`) **não** é
  apagado: é cópia interna de segurança, não estado visível, e é o único
  caminho que sobra se a pessoa se arrepender e não tiver baixado o backup.
- Fricção proporcional: o modal lista o que vai embora com **contagens
  reais** (`describeLocal()`), oferece "Baixar backup antes" num toque e
  exige digitar `APAGAR`. É a ação mais destrutiva do app e a única que
  alcança a nuvem — não reduza essa fricção sem motivo forte.

Regras que qualquer feature de persistência nova precisa respeitar:

- **`dataWeight()` é a fonte da verdade de "isso é dado real"**, e o estado
  de fábrica precisa pesar **zero**. Um aparelho recém-aberto já grava
  categorias padrão, habilidades padrão, gamificação zerada e estado do
  onboarding — se qualquer um desses pesasse > 0, um aparelho vazio
  pareceria cheio e sobrescreveria a nuvem de novo. Ao adicionar uma chave
  nova em `SYNCED_KEYS`, **adicione também o caso dela em `dataWeight()`** e
  em `DATA_KEYS` de `backup.js`; sem isso ela não entra no backup e não conta
  na decisão de sincronização. Se for lista ou mapa, declare também em
  `LIST_ID`/`MAPS` de `js/merge.js`; sem isso, dois aparelhos não se juntam.
- `navigator.storage.persist()` é pedido no boot (`requestPersistentStorage`)
  pra o navegador não descartar os dados sozinho (pressão de armazenamento,
  inatividade — a regra dos ~7 dias do iOS). Não protege contra o usuário
  limpar os dados do site de propósito: pra isso só o backup em arquivo
  resolve, e o painel diz isso na cara em vez de dar falsa segurança.
- O texto do painel e do modal de conflito é deliberadamente honesto sobre o
  risco ("limpar o histórico apaga tudo", "armazenamento não é permanente").
  Não suavize isso: foi justamente a falsa sensação de segurança — "tenho
  sincronização, então estou protegido" — que fez a perda doer.

## Projetos, tarefas, listas e planos de estudo

**Onde mora** (pedido dele, janeiro/2027): tarefas soltas e listas ficam na view
`quests` (Missões), abaixo da agenda (`questsHtml`, em `#pdmQuestsRoot`); a view
`projetos` tem só projetos, planos e as tarefas ligadas a eles (`listFromProjects`).
Não devolva tarefa solta nem lista pra Projetos. A primeira aba das tarefas segue o
dia escolhido na agenda (`listForDay`), então a agenda não repete tarefas. Lista
aberta é subpágina de Missões; projeto aberto, de Projetos.

É a parte "Notion" do app, pedida pelo usuário: tirar da cabeça
o que precisa ser feito, sem exigir objetivo nem hábito. **Tarefa não é missão**:
missão vem de hábito, tem status e custa XP se for perdida; tarefa é solta, só
tem feito ou não feito e nunca pune.

- Duas chaves: `mestre-projects` (projetos, `kind` = `projeto`/`estudo`/`lista`,
  com `sections`, `domains`, `mocks`, `errors`, `routine` dentro) e
  `mestre-tasks` (todas as tarefas, com `projectId`/`sectionId` ou soltas).
  Separadas de propósito: riscar uma tarefa não regrava o projeto, e a junção
  entre aparelhos trabalha tarefa por tarefa.
- **XP**: concluir tarefa dá `XP_RULES.taskCompleted` e conta pra sequência
  (`PdmGamification.recordTaskCompleted`); reabrir estorna. **Item de lista não
  dá XP** (`givesXp`), senão lista de mercado viraria fábrica de nível. Se o
  projeto aponta uma habilidade, o XP vai pra ela.
- **Captura rápida** (`parseQuickTask`): "Pagar luz amanhã 9h" vira data e hora.
  Na dúvida ela não adivinha: "estudar 2h" é duração, "1/2 kg" não é data. Em
  lista o texto entra literal. Mudou a regra? Teste esses casos.
- **Tocar na linha**: em lista risca o item (é o que se faz no mercado), no
  resto abre a tarefa.
- **Plano de estudo**: etapas com data (a de hoje abre sozinha, `currentSection`),
  rotina diária, simulados com meta e nota ponderada pelas áreas (`mockScore`,
  `null` enquanto faltar área) e caderno de erros com revisão em 2, 7, 21 e 45
  dias (`REVIEW_STEPS`), em que a pista é a pergunta e a regra, a resposta
  ("Esconder respostas" na lista é só leitura: não mexe na data de revisão). Nasce de modelo (`PdmStudyPlans.TEMPLATES`, que
  `schedule()` distribui até a data da prova), de texto colado
  (`parsePlanText`: `## Etapa (dd/mm a dd/mm)`, `- [x] tarefa`, `@prova`,
  `@dominio`, `@rotina`, `@simulado`), da IA (devolve esse mesmo texto pra
  pessoa ajustar antes) ou do zero.
- **Linha de base** (`baselineFrom`, `pdmOpenBaselineForm`): acertos das primeiras
  questões, antes de estudar. Mora em `mocks` com id fixo `baseline` (dois aparelhos
  nunca criam duas); quem quer só os simulados usa `listMocks()`, não `p.mocks`. Aceita
  só o total ou as áreas, e toda nota de simulado mostra os pontos desde ela.
- **O repositório é público**: modelo é roteiro genérico. Dado pessoal de estudo
  (data de prova, elegibilidade, notas) nunca entra em `study-plans.js`.
- **Lembrete com o app fechado só pelo Google Agenda** (`pdmTaskToCalendar`): com
  Client ID configurado cria o evento com o aviso; sem ele abre a tela de novo
  evento já preenchida. O formulário diz isso na cara; não prometa o contrário.
- **Modelo é ponto de partida**: mudar `TEMPLATES` só vale pra planos criados dali
  em diante, nunca mexe num plano que a pessoa já está usando. Por isso a edição
  do projeto tem **Arquivar** e **Excluir** lado a lado: trocar de plano é criar o
  novo e excluir o antigo. A confirmação lista o que vai embora de verdade.
- Exclusão grande pedida pela pessoa (`clearDone`, `deleteProject`) passa por
  `onPurpose()`, senão a proteção da nuvem segura o envio achando que é defeito.
- Página do projeto é uma subpágina da view, registrada com `pdmNavSetSubpage()`
  pra o Voltar retornar à lista. Treino em andamento usa o mesmo caminho.

## Treinos

View `treinos`, irmã de Dieta e Saúde (alternador no topo das três; o botão "Corpo"
da barra inferior vale por todas e abre a última usada, ou o treino aberto).

- `mestre-workouts` são as fichas (o que pretendo fazer) e
  `mestre-workout-sessions` as sessões (o que foi feito). Sessão é retrato: copia
  a ficha ao começar, então editar a ficha não reescreve o passado.
- `finishedAt: null` = treino em andamento, no máximo um. **Cada série é salva na
  hora**: fechar o app no meio não perde nada. Ao terminar, só as séries marcadas
  viram histórico, e treino sem série nenhuma não conta.
- **Exercício é identificado pelo nome** (sem acento nem caixa), não por id: o
  "Supino reto" de duas fichas tem uma evolução só. Tipos em `TYPES`: `carga`,
  `corpo`, `tempo`, `cardio`.
- Séries novas já vêm com o que foi feito da última vez. Recorde compara a força
  estimada pra uma repetição (Epley, até 12 reps) e **exige marca anterior**: a
  primeira vez não bate recorde.
- **Cardio não tem séries, só duração** (guardada como uma série única). Dá pra
  marcar dentro de um treino ou lançar sozinho (`logCardio`, `pdmOpenCardio`).
  Sessões antigas com várias séries e km são somadas na leitura (`doneSets`).
- **Gasto do cardio** (`cardioKcal`): (MET − 1) × peso × horas. Desconta 1 MET
  porque o gasto em repouso já está na meta diária. É calculado na leitura, nunca
  salvo, com o peso que valia no dia (`PdmBody.weightOn`), então corrigir peso ou
  duração corrige tudo. Sem peso usa 70 kg e a tela avisa.
- Terminar dá `XP_RULES.workoutCompleted` na habilidade `saude`; excluir estorna.
- O descanso conta pelo relógio (`rest.until`), não por contagem: com a tela
  apagada o navegador atrasa os timers.

## Saúde (exames, indicadores e remédios)

View `saude`, a terceira de Corpo (Dieta, Treino, Saúde), com cinco abas: Geral,
Exames, Indicadores, Remédios e Lembretes. Independente do resto: sem XP, e
"Zerar todo o progresso" não toca nela ("Começar do zero" apaga).

- **Diretrizes do usuário, não negociáveis**: a IA só transcreve o documento;
  nada é salvo sem a pessoa conferir; o arquivo original nunca é guardado; a
  referência fica como o laboratório escreveu; **nenhum diagnóstico ou
  recomendação**, nem da IA nem do app. "Acima/Abaixo" é a comparação com a
  referência do próprio laudo, e a tela diz isso.
- **Leitura** (`PdmHealthAI.readExam`): PDF ou fotos vão embutidos no pedido ao
  Gemini, pela mesma chave da Dieta. O arquivo vive só em `examDraft.files` e some
  quando a leitura dá certo. Antes do envio a tela avisa que, com chave gratuita,
  o Google pode usar o conteúdo e revisá-lo com pessoas. Não tire esse aviso.
- **Rascunho de conferência fica só na memória**: fechar o modal não o perde (a
  aba Exames oferece continuar), recarregar perde.
- **Números** (`parseValue`, `parseRef`): "5.700" é milhar e "5,7" é decimal.
  Referência com mais de uma faixa (sexo, idade, risco) devolve vazio de
  propósito: quem escolhe a faixa é a pessoa, no mínimo e máximo do formulário.
  Na dúvida, sem marca. Mudou a regra? Confira esses casos.
- **Indicador não é gravado**: é a soma dos resultados de mesmo nome (com
  `ALIASES`) e mesma unidade. Unidades diferentes nunca se misturam. Nome que o
  app não junta sozinho a pessoa junta renomeando.
- **Remédio**: `schedules` guarda a agenda com a data em que passou a valer, então
  mudar o horário não reescreve a adesão passada. Encerrar é `endedAt`; "Usar de
  novo" cria outro cadastro, e o período antigo continua no histórico.
- **Dose** só é gravada quando respondida, com id `remédio|data|hora` (dois
  aparelhos nunca duplicam). Sem resposta em dia passado é "sem registro",
  deduzido. Horário de antes do cadastro aparece mas não conta na adesão.
- **Lembretes** seguem a regra de sempre (só com o app aberto), com os botões
  "Tomei" e "Adiar" na notificação: o service worker repassa pro app, ou abre
  `#dose=...&act=...` se ele estiver fechado (`pdmHealthBoot`). Com o app fechado,
  quem avisa é o Google Agenda, com evento que se repete
  (`PdmHealth.calendarEvents`, `PdmGCal.pushRecurring`).
- A Home mostra só o que falta tomar hoje; sem nada, o painel não aparece.
- **O repositório é público**: nunca ponha exame, remédio ou qualquer dado real de
  saúde do usuário em código, teste ou print. Só exemplo inventado.

## Resumo do dia e atalhos do ícone

`js/day-summary.js`, painel "Resumo do dia" na view `config`. Nasceu do pedido de um
widget: **widget de verdade exige app Android nativo**, então isto é uma notificação
fixa (tag `resumo-dia`, silenciosa) com as missões e tarefas que faltam.

- Opcional e por aparelho (`mestre-day-summary`, fora da nuvem e do backup).
- `renderAll()` chama `refresh()`, que só reenvia se o texto mudou.
- Com o app fechado, depende de o navegador acordar o service worker
  (`periodicsync`), sem garantia. Os próximos 7 dias ficam prontos no cache
  `heroi-resumo`, que o `activate` do `sw.js` preserva, e o título sempre leva a
  data. O painel diz esses limites; não prometa mais que isso.
- **Atalhos** (`shortcuts` no `manifest.json`) abrem `#ir=missoes`, `#ir=nova-tarefa`
  ou `#ir=refeicao`, os mesmos destinos do toque na notificação (`PLACES`). Com uma
  janela aberta ou o onboarding na tela, o atalho não faz nada, pra não atropelar.

## App Android (`android/`)

APK de uso pessoal, pedido explícito do usuário. É uma **casca**: uma WebView abre o
site publicado, então tela nova chega sem APK novo. Só o que o navegador não faz é
nativo, em Java, sem framework.

- **O que só muda com APK novo**: widget, papel de parede, abertura, lembretes, login.
- **`PdmNative.active`** diz se estamos dentro do APK. Lá não existe `Notification`
  e o Google bloqueia login por popup, então lembretes, resumo do dia, login,
  backup e a agenda têm um ramo próprio. Texto que fala de "app fechado",
  "navegador" ou "baixar" precisa dos dois jeitos.
- **Plano** (`buildPlan` em `js/native.js` → `Plan.java`): 14 dias de resumo e
  lembretes, cor do tema, título e sequência. É a única coisa que o nativo guarda,
  e não é fonte da verdade. Sai a cada `renderAll()`, só se mudou. Lembrete tem uma
  origem só, `PdmReminders.collect(dias)`, usada pelo navegador e pelo APK.
- **Lembretes** (APK 1.1): todo aviso de missão, tarefa ou dose tem **Feito/Tomei**
  (abre o app, que é quem marca: `#item=etiqueta&act=done`, `PdmReminders.boot`) e
  **Adiar 15 min**, que é todo nativo e não abre o app (`adiados` em `Reminders.java`;
  no navegador, `mestre-snoozed`). Remarcar no app ganha do adiamento. A etiqueta é
  `hábito|data`, id da missão ou id da tarefa.
- **Modo alarme** é por item (`alarm` na tarefa, na missão avulsa, em `habit.reminder`
  e no remédio), nunca padrão. Toca no volume do despertador até ser respondido, por no
  máximo 10 minutos, e depois vira aviso comum. Quem toca é o aviso (`FLAG_INSISTENT`),
  segurado por `RingService`, um da fila por vez. **Serviço + aviso colorido não é
  enfeite**: sem isso o Android 16 junta o alarme aos outros avisos do app e ele fica
  mudo e sem acender a tela (visto no teste). `AlarmActivity` é só a tela com os botões por cima do bloqueio, e esconde o nome do
  remédio quando o Android esconde avisos. Sem padrão de vibração próprio: ele não quis.
- Campos de lembrete de qualquer formulário saem de `PdmReminders.selectHtml` e
  `alarmHtml`. Missão reagendada (`adiada`) continua em aberto: use `PdmHM.isOpenMission`.
- **Mensagens são lista fechada** (`onMessage`): a página só pede o que está lá.
  Mensagem nova precisa funcionar com APK antigo, que a ignora.
- **Segurança, não afrouxe**: só o endereço do site abre dentro do app, sem acesso a
  arquivo, sem HTTP, sem backup do Android, receptores não exportados; marcar dose,
  missão ou tarefa de fora exige a senha interna; aviso de remédio é privado (some da tela bloqueada
  quando o Android está configurado pra esconder conteúdo).
- **Login**: Credential Manager devolve um comprovante que entra em
  `signInWithCredential`. Depende de o app estar registrado no Firebase com o nome
  do pacote e o SHA-1 da chave de assinatura. `googleClientId` é público.
- **A chave de assinatura nunca entra no repositório nem no GitHub.** O Actions
  entrega o APK sem assinatura (`app-release-unsigned.apk`, em texto no registro) e
  a assinatura é feita fora, com a chave que está com o usuário. APK assinado com
  outra chave não atualiza: exige desinstalar (os dados voltam da nuvem) e
  registrar o SHA-1 novo.
- **Cena** (`Scene.java`): dia, noite (20h às 6h) e dia completo, a mesma no papel de
  parede e na abertura. Cada quadro guarda máscaras (vermelho = branco, verde = cor
  do tema, transparência = silhueta). Só anima à vista; economia de bateria para.
- **Widget** (`HeroWidget.java`): uma imagem desenhada, porque widget não aceita
  forma torta nem fonte própria. Remédio não aparece nele.
- **Testes**: `.claude/tools/fluxo-apk.js` (a web com um Android falso) e o workflow
  `android.yml`, que compila e roda `android/teste/celular.js` em Android 16, 15 e 10
  emulados, mais `alarme.js` (modo alarme e botões, com o app fechado), `reinicio.js` (ligar o celular com e sem o papel de parede) e
  `travar.js` (sair e voltar muitas vezes). "System UI isn't responding" aparece no
  emulador até sem o app; já um travamento **do Herói** é defeito.
- **A tela nunca espera trabalho pesado**: ler quadro, desenhar widget e avisar rodam
  em outra thread, sem trava compartilhada com o desenho (ver `Scene.java`).
- Push só em `android/` não publica o site.

## Dieta (registro de calorias e macronutrientes)

`js/diet-data.js` (`window.PdmDiet`), `js/diet-foodsearch.js`
(`window.PdmFoodSearch`), `js/diet-ai.js` (`window.PdmDietAI`) e
`js/diet-ui.js`. View própria `diet`.
Domínio **independente** de Hábitos/Missões/Objetivos/Gamificação — mesmo
tratamento de acompanhamento pessoal, sem XP: os módulos de dieta
não chamam `PdmGamification` nem são chamados por ela.

- **Entrada = snapshot**: cada registro (`PdmDiet.addEntry`) grava
  `kcal`/`protein`/`carbs`/`fat` já calculados pra porção registrada, não uma
  referência viva a um alimento — mesmo princípio de missão herdando dados
  do hábito no momento da geração (ver "Hábitos & Missões"). Editar a busca
  depois não reescreve o que já foi salvo.
- **Três fontes pra popular um registro, todas convergindo pro mesmo passo de
  "confirmar porção"** (valores por 100g + campo de gramas com recálculo ao
  vivo, `pdmDietRecalcPortion`): busca por nome (base BR + Open Food Facts),
  foto (IA) e estimativa por nome via IA (ver abaixo). Os 4 totais nessa
  tela (`pdmDietTotalKcal`/`Protein`/`Carbs`/`Fat`) são campos **editáveis**,
  não só texto — toda fonte aqui é estimativa (base genérica, IA), então se o
  usuário tiver o valor exato à mão (rótulo, por exemplo) corrige direto ali
  antes de salvar; `pdmDietConfirmPortion` lê o que estiver nos campos na
  hora de salvar, não recalcula por conta própria.
- **Lançamento por macros** (modo `macros`, o padrão: é o que o usuário mais
  usa): registra o total de uma refeição ou do **dia inteiro**. Registros do
  antigo modo Manual seguem com `source: 'manual'`.
  - **Escrever o que comeu** (`pdmDietAskMeal` → `PdmDietAI.estimateMeal`) é o
    caminho principal: texto livre, a IA devolve comida por comida na porção, o
    app soma e preenche os macros. A lista fica na tela pra conferir; nada é
    salvo sem tocar em Adicionar. Falha da IA nunca apaga o que já estava
    preenchido, e resposta que chega depois de fechar o registro é ignorada.
  - **Calorias saem dos macros** (`PdmDiet.kcalFromMacros`, 4/4/9) em todo lugar
    em que se digita macro: aqui, na porção e nas metas (nestas, só com os três
    preenchidos). Mexeu num macro, recalcula, mesmo que houvesse um valor
    digitado: a regra antiga ("digitado nunca é sobrescrito") parecia defeito.
  - Só calorias também vale. "Dia inteiro" é `macrosOnly`, some ao sair do modo e
    **soma** com o que já foi lançado; a prévia mostra o total do dia.
  - Campos numéricos são texto com `inputmode="decimal"` e aceitam vírgula.
  - `pdmOpenDietAddModal` esvazia o corpo antes de desenhar, senão a preservação
    de campos traria de volta os valores do registro anterior.
- **Editar um registro** (`pdmOpenDietEdit`, `#pdmDietEditModal`): tocar na linha
  muda nome, refeição, macros, calorias e gramas. Mudar as gramas ajusta tudo na
  proporção (`dietEdit.base`); mudar macro recalcula as calorias. Editado em dois
  aparelhos, vale o `updatedAt` mais novo.
- **Saldo do dia = meta + gasto do cardio** (`kcalBudget`). A UI da dieta lê de
  `PdmWorkouts`/`PdmBody`; sentido único, `PdmDiet` continua sem saber deles.
- **Colar histórico** (`parseHistory` em `js/body-ui.js`): uma linha por dia, em kg
  ou kcal, com data completa. Só preenche data sem registro (`PdmBody.addMissing`,
  `PdmDiet.addMissingDays`); nunca troca o que existe.
- **Média de 7 dias** (`PdmDiet.weekKcal`, `renderDietWeek`): os 7 dias fechados
  antes de hoje, ou os 7 que terminam no dia aberto quando é passado. Dia sem
  registro fica fora da conta (não é zero) e hoje só entra amanhã. A meta
  comparada é a média do saldo (`kcalBudget`) dos mesmos dias, com o cardio.
- **Evolução** (`PdmBody`): um registro por data com peso, circunferência abdominal
  (pelo menos um dos dois) e foto opcional. O alternador Peso/Abdômen (`METRICS`)
  troca números, gráfico e lista; uma medida por vez, porque kg e cm no mesmo
  desenho pediriam duas escalas. Pesos em `mestre-weights` (`{data: {kg, updatedAt}}`),
  abdômen em `mestre-waist` (`{data: {cm, updatedAt}}`) e fotos em
  `mestre-monthly-photos`. Chaves separadas de propósito: pesar no celular e medir
  no PC no mesmo dia se juntam, e um aparelho desatualizado não apaga a medida.
  Só números: nada de dizer se a medida é boa ou ruim. Até a v42 era um registro por MÊS (`AAAA-MM`,
  com o peso junto da foto): esses são lidos como estão e só ganham dia se a
  pessoa editar. **Não migre em massa nem invente o dia.**
- **Busca por nome — duas fontes combinadas** (`js/diet-foodsearch.js`):
  uma base própria de ~70 pratos/alimentos brasileiros comuns (`BR_FOODS`,
  valores por 100g tipo TACO/USDA, embutida no arquivo — sem rede, nunca
  falha) **+** Open Food Facts (API pública, **sem chave nenhuma**, nem
  client ID restrito por domínio como o Google Agenda — aqui é totalmente
  anônima). A base local existe porque o Open Food Facts sozinho é fraco
  pra comida caseira/genérica em português (é montado principalmente por
  leitura de rótulo de industrializado) — "ovos mexidos" ou "pão com
  manteiga" não existiam lá. `searchByName()` busca nas duas e mostra a
  base local primeiro (mais relevante pra prato caseiro), Open Food Facts
  depois (forte em industrializado/marca) — resultado da base local nunca
  desaparece mesmo se a rede falhar. Busca por palavra (`ovo mexido` acha
  `Ovos mexidos`, singular/plural não trava), sem acento/case (`pao`
  acha `Pão`).
- **3º nível de fallback — estimativa por IA a partir só do nome**
  (`PdmDietAI.estimateFromName`, `pdmDietAskAI` em `js/diet-ui.js`): se nem a
  base local nem o Open Food Facts acham nada (ou o usuário quer conferir uma
  alternativa), um botão "Perguntar à IA" no próprio passo de busca manda o
  texto digitado pro Gemini com um prompt pedindo estimativa nutricional —
  mesma chave/config do reconhecimento por foto (`callGemini`, helper
  compartilhado entre as duas features em `js/diet-ai.js`), mesmo formato de
  retorno ("por 100g + porção", cai na mesma tela de confirmação). Existe
  porque não há uma API de busca de texto livre gratuita/sem-chave que
  devolva número pronto de nutriente (a Google Custom Search, por exemplo,
  devolveria links de página, não um JSON estruturado) — uma IA generativa
  resolve isso direto. Se a chave ainda não estiver configurada,
  `pdmOpenGeminiConfigModal()` abre e, ao salvar, **retoma sozinho** a
  pergunta pendente (`pdmSubmitGeminiConfig` chama `pdmDietAskAI()` de volta)
  em vez de forçar o usuário a clicar de novo. O modo Macros continua
  disponível como último recurso pra qualquer prato que nem assim resolva.
- **Reconhecimento por foto — Gemini (Google AI)**: diferente do Client ID
  do Google Agenda ou da config do Firebase, uma chave de API do Gemini
  autoriza chamadas **cobráveis** (mesmo que dentro da faixa gratuita) — só é
  seguro colar no app se o usuário **restringir a própria chave por
  referenciador HTTP (HTTP referrer)** ao domínio publicado, no Google AI
  Studio/Cloud Console. O modal de config (`#pdmGeminiConfigModal`, hoje
  compartilhado entre foto e estimativa por nome) explica esse passo
  explicitamente — não é opcional pular essa parte da explicação. Chave
  guardada em `mestre-gemini-api-key` e gravada **por `window.storage`**,
  porque ela sincroniza como credencial (mesmo tratamento do
  `mestre-gcal-client-id`) — ver `CREDENTIAL_KEYS` em "Sincronização em
  nuvem": viaja pro Firestore privado do usuário pra não ter que ser
  recolada em cada aparelho, mas pesa zero e **nunca** vai pro repositório
  público. Sem SDK carregado sob demanda (diferente do Firebase) —
  a API do Gemini é um REST simples, `fetch` direto. Modelo fixo numa
  constante (`MODEL` em `js/diet-ai.js`) fácil de trocar se a Google
  descontinuar o nome atual.
- **O seletor de refeição redesenha o corpo INTEIRO do modal**
  (`pdmDietSetMealType` → `renderDietAddBody`), então `renderDietAddBody()`
  captura e restaura os campos em preenchimento (`DIET_ADD_LIVE_FIELDS`, via
  os helpers `captureFormValues`/`restoreFormValues` de `js/utils.js`). Sem
  isso, digitar o alimento e **depois** tocar em "Café da manhã" apagava o
  texto — e o usuário lia isso como "a busca não acha esse alimento nessa
  refeição" (bug real relatado; quem ficava na refeição padrão "Outro" nunca
  tocava no seletor e por isso não via nada de errado). A lista cobre os três
  modos e também os totais editáveis da porção: perder uma correção de
  rótulo por trocar a refeição é o mesmo problema. Os ids são distintos por
  modo/passo, então trocar de modo ou de alimento continua começando limpo —
  é o que garante que o alimento novo não herde os totais do anterior. Se um
  campo novo nascer nesse modal, **ele entra nessa lista**.
- **Metas diárias são opcionais por nutriente** (`PdmDiet.getGoals`/
  `setGoals`, `null` = sem meta): a barra de progresso de cada nutriente
  (calorias usa `.pdm-xpbar`, macros usam `.pdm-skill-bar` — reaproveita os
  mesmos componentes visuais da Gamificação/Habilidades) só aparece pros
  nutrientes com meta definida.
- **"Zerar todo o progresso" NÃO apaga o registro de dieta** — mesmo
  tratamento das fotos de Evolução: é histórico pessoal, não progresso de
  gamificação. Por isso `PdmDiet` não tem (nem precisa de) um `resetAll()`.
- Sincroniza em nuvem como qualquer outra chave real de progresso —
  `mestre-diet-entries`/`mestre-diet-goals` estão em `PdmSync.SYNCED_KEYS`.

## Estatísticas e Evolução

`js/stats-data.js` (`window.PdmStats`) + `js/stats-ui.js`. View própria
`estatisticas`, entre Dieta e Configurações no nav. Consolida/analisa dados
que já existem — **não é dono de nenhum dado próprio, não persiste nada**
(sem chave em `window.storage`, portanto nada a sincronizar ou zerar).

- **Único módulo do app com permissão de depender simultaneamente de
  `PdmHM`/`PdmGoals`/`PdmGamification`** — todo o resto mantém esses três
  desacoplados entre si de propósito (ver "Estado real da arquitetura"), mas
  análise cross-domain é a própria razão desse módulo existir. Só **lê**
  (via as APIs públicas já existentes de cada módulo), nunca escreve de
  volta e nunca duplica regra: XP, nível, streak, Battle Pass, progresso de
  objetivo e estatística de hábito continuam sendo calculados só pelos
  módulos donos — este arquivo só agrega/deriva o resultado já calculado
  por período/filtro.
- **Princípio inegociável, refletido em código**: toda métrica sem
  denominador/dado suficiente devolve `null` (nunca um `0` disfarçado de
  resultado real) — quem decide como exibir "dados insuficientes" é a UI
  (`overviewTile()` em `js/stats-ui.js`), nunca a camada de dados. Um `0`
  legítimo (ex: "0 missões canceladas", "0 sequência atual") continua
  aparecendo normalmente — a regra é só sobre taxas/médias sem base real
  pra calcular, não sobre contagens genuinamente zero.
- **Duas pequenas adições aditivas ao schema existente**, os únicos gaps
  reais que impediam calcular a spec com honestidade (nada foi inventado):
  `Goal.completedAt` (`js/goals-data.js`, seta/limpa em `updateGoal()` toda
  vez que cruza a fronteira de status "concluído", simétrico à lógica já
  existente de `xpAwarded` mas rastreado à parte) e
  `PdmHM.listMissionsInRange(startISO, endISO)` + `listAllMissions()`
  (`js/habits-missions-data.js` — antes só existia
  `listMissionsForDate` de um dia só; filtra por `scheduledDate`, a data
  original imutável, não `date`, mesmo raciocínio de "nunca gerar missão
  olhando `date`" já documentado em Hábitos & Missões).
- **XP por período reaproveita o ledger que já existia**
  (`PdmGamification.getHistory()`, já loga todo evento com XP desde antes
  desta feature) em vez de recalcular do zero. Esse histórico é limitado
  aos últimos 200 eventos (ver "Gamificação") — `sumHistoryXp()` sinaliza
  `possiblyTruncated` quando o período pedido pode ultrapassar essa janela,
  e a UI mostra um aviso em vez de fingir precisão que não tem.
  **XP por habilidade dentro de um período**, por outro lado, não tem
  ledger próprio (`STATE.skills[categoria]` só guarda o total corrente) —
  `computeSkillStatsSection()` reconstrói isso somando
  `mission.xpAwarded`/`xpPenaltyApplied` das missões da categoria resolvidas
  no período (o bônus de `skillLevelUp` não entra nessa soma porque ele
  nunca foi somado em `STATE.skills[categoria]`, só no XP geral).
- **Heatmap de consistência**: intensidade é **relativa à própria
  distribuição do usuário no ano** (quartis dos dias com atividade,
  `computeHeatmapYear`), não um limiar fixo tipo "5+ = melhor" — pedido
  explícito da spec pra não incentivar excesso, só mostrar consistência.
- **Recordes são vitalícios, não escopados por período** (`computeRecords`,
  varre `listAllMissions()` uma vez) — diferente de todo o resto do módulo,
  de propósito: "maior sequência", "mais missões numa semana" etc. são
  marcas pessoais de sempre, não do período selecionado na tela.
- **Insights são 100% regra + dado real, zero IA** — a "IA Coach" citada na
  spec original é feature futura que vai **consumir** essas estatísticas,
  não faz parte desta entrega. Cada insight só aparece com dado real
  suficiente pra sustentá-lo (ex: sequência precisa de 3+ dias; "melhor
  consistência" precisa de 2 períodos anteriores completos pra comparar;
  "taxa por horário do dia" precisa de 5+ missões com horário definido).
- **Renderização não entra no `renderAll()` global** — `pdmRenderStats()` só
  roda quando o usuário navega pra `estatisticas` (`pdmGoto`), de propósito
  (spec pede performance: não recalcular agregações grandes à toa em toda
  mutação do app). Trocar período/filtro/ano do heatmap ou expandir/colapsar
  uma seção redesenha só a raiz `#pdmStatsRoot`, mas re-renderiza tudo do
  zero — por isso o estado de aberto/fechado de cada `<details>` reseta ao
  trocar período ou filtro (aceitável: o usuário troca período com pouca
  frequência comparado a navegar dentro da tela já aberta).
- **Sem gráfico de terceiros** — barras (`.pdm-stats-bars`) e heatmap
  (`.pdm-heatmap-grid`) são CSS puro, mesma filosofia zero-dependência do
  resto do app. Períodos com mais de 60 dias agrupam a série diária por
  semana (`chartSeriesForRange`, usa `PdmStats.groupByWeek`) pra não
  desenhar 90+ barras ilegíveis no mobile.
- **Disciplina Score**: a spec pede preparar a estrutura mas avisa
  explicitamente pra não inventar métrica falsa se ainda não existir —
  `PdmStats.getDisciplineScore()` devolve `null` de propósito hoje; a seção
  "Evolução da Disciplina" já mostra tudo que é real (médias, melhor/pior
  dia) e só sinaliza que o score composto ainda não foi implementado.
- **Sem persistência própria**: preferências de período/filtro/ano do
  heatmap vivem só em memória (`statsState` no closure de `stats-ui.js`) —
  resetam ao sair da view/recarregar a página, propositalmente (não é
  progresso nem preferência de longo prazo que justifique `localStorage`).

## Uso Digital (Android) — pendente de decisão arquitetural, NÃO implementado

Feature pedida (agosto/2026): tela "Uso Digital" mostrando tempo de tela,
apps mais usados, categorização de apps, distribuição por categoria, linha
do tempo do dia, heatmap de uso, evolução, e correlação (nunca causalidade)
com Missões/Hábitos/Objetivos — tudo via `UsageStatsManager` do Android.

**Por que está pausada**: `UsageStatsManager` é API nativa Android
(`android.app.usage`), acessível só por código Kotlin/Java rodando dentro
de um app instalado com a permissão especial `PACKAGE_USAGE_STATS`. Não
existe equivalente Web — nenhum navegador expõe uso por app pra uma página,
nem pra PWA instalada. Diferente do caso "backend" (onde o app já é capaz
tecnicamente, só falta decidir infra), aqui a barreira é de **plataforma**:
a Jornada do Herói é 100% web (HTML/CSS/JS puro, deploy `git push` →
GitHub Pages, zero build nativo) — pra essa feature funcionar de verdade
(API real, permissão real, sem dado fictício), o app precisaria ganhar uma
casca Android nativa via algo como Capacitor + um plugin Kotlin próprio
fazendo a ponte com `UsageStatsManager`, e passaria a exigir Android
Studio/Gradle pra compilar/assinar um APK/AAB — modelo de distribuição
totalmente separado do deploy atual.

**Decisão do usuário (perguntado explicitamente via AskUserQuestion)**: não
implementar agora — só documentar como feature futura, mesmo tratamento já
dado a "IA Coach" e sincronização bidirecional do Google Agenda (ver
"Rebrand" acima). Se pedirem essa feature de novo no futuro, a pergunta já
está respondida: **não fingir com dado fictício, não construir a casca
nativa silenciosamente** — confirmar de novo se o usuário quer investir
nesse escopo antes de tocar código. A spec completa (permissão/consentimento,
telas, categorias, heatmap, integrações com Missões/Hábitos/Objetivos,
insights sem culpabilização, sem XP por reduzir tela) está preservada no
histórico da conversa que gerou esta nota, pra não precisar ser re-pedida
do zero quando essa decisão for tomada.

## Design system

Prefixo `pdm-` em todas as classes (evita colisão, já que é tudo um arquivo
só). Antes de criar uma classe nova, veja se já existe um padrão equivalente.

Paleta (custom properties em `.pdm-root`):
- `--void` / `--void-2`: fundo (quase preto) e linhas de lista
- `--panel` / `--panel-2`: miolo dos painéis
- `--gold` / `--gold-pale` / `--gold-dim`: cor de destaque/ação primária
- `--blade` / `--blade-ink` / `--blade-dim`: a **lâmina invertida**, par de
  maior contraste do modo atual (branco/preto no escuro, ameixa/branco no
  claro). Marca o item selecionado e as etiquetas de seção
- `--rose` / `--rose-pale`: alerta/destrutivo
- `--fog`: texto principal, `--dim`: texto secundário
- `--line` / `--line-soft`: bordas (contorno de campo e check usa `--dim`,
  que passa de 3:1)

**Direção visual: menus de Persona** (dezembro/2026, pedido explícito do
usuário). Formas irregulares levemente tortas, uma cor dominante, item
selecionado invertido e com caco de cor atrás, tipografia condensada enorme.
É inspiração, não cópia: nenhum logotipo, arte, fonte ou texto dos jogos
entra no repositório, que é público. O agente `.claude/agents/persona-ux.md`
guarda os princípios e os pisos de usabilidade;
`.claude/tools/auditoria-ui.js` mede toque, texto e contraste em todas as telas.

**Modo (escuro/claro) e cor de destaque são personalizáveis** (`js/theme.js`,
`window.PdmTheme`, painel "Aparência" na view `config`).

- **Cor de destaque**: `--gold`/`--gold-pale`/`--gold-dim` viram
  `var(--user-gold, <hex padrão>)` em `.pdm-root`, e `PdmTheme.apply(hex)`
  seta `--user-gold`/`--user-gold-pale`/`--user-gold-dim` em `:root` — como
  praticamente todo elemento interativo (botões, nav ativa, barras de XP,
  badges, bordas de destaque) já usa o token `--gold`, trocar esse valor
  retema o app inteiro sem tocar em cada componente. `deriveShades(hex, modo)`
  calcula pale/dim automaticamente (mistura com branco/preto), então o
  usuário escolhe uma cor só (picker livre ou preset) e as 3 variações saem
  consistentes. Cada modo guarda sua própria cor (`accentDark`/`accentLight`
  separados em `mestre-theme`) — trocar de modo não perde a escolha feita
  no outro, e cada um tem seus próprios presets/padrão (pastéis no claro).
- **Modo claro** (`.pdm-root[data-theme="light"]`, `PdmTheme.setMode('light')`):
  redefine `--void`/`--void-2`/`--panel`/`--panel-2`/`--line`/`--line-soft`/
  `--fog`/`--dim`/`--rose`/`--rose-pale`/`--blue-pop` pra uma paleta pastel
  clara (fundo rosa/lavanda bem claro, cards brancos, texto ameixa escuro).
- **`--on-accent`**: texto/ícone em cima de preenchimento de `--gold`.
  `js/theme.js` escolhe tinta ou branco pelo contraste com a cor que o
  usuário escolheu (vermelho pede branco, amarelo pede preto). Nunca use
  `--void` nem um hex ali. Pelo mesmo motivo `--gold-pale`, que é usada como
  TEXTO, é ajustada até passar de 4,5:1 sobre o painel.
- **Nunca escreva a cor de destaque em rgba fixo**: use
  `color-mix(in srgb, var(--gold) N%, transparent)`. Havia brilhos dourados
  fixos que ignoravam a cor escolhida.
- É preferência de dispositivo, não progresso: `PdmTheme.setAccent`/
  `setMode`/`resetAccent` gravam em `localStorage` direto (`mestre-theme`),
  fora do fluxo de `window.storage`/`STATE`, e "Zerar todo o progresso" não
  mexe nisso (é preferência do aparelho). `PdmTheme.init()` roda
  logo no início do boot (`init()` no script legado), pra o tema já estar aplicado quando a tela carrega.

Tipografia: `Anton` (títulos e números; só existe em peso 400, então
declare `font-weight:400` ou o navegador engrossa artificialmente), `Oswald`
(rótulos), `Inter` (corpo), `Space Mono` (metadados). Fontes são locais: o
`@import` do Google Fonts que existia antes **nunca funcionou**, porque
`@import` só vale antes de qualquer outra regra.

Estética: formas via `clip-path`, nunca `border-radius`. Painel e modal
desenham a moldura em `::before`/`::after` (contorno + miolo, `z-index:-1`
com `isolation:isolate`), e não com `clip-path` no próprio elemento: assim
etiquetas e linhas podem sair da borda. Quem inclina é a forma; texto
corrido fica reto.

Mobile, pisos que a auditoria cobra: toque ≥ 40px (44 em ação principal),
texto ≥ 12px (11,5 em rótulo condensado), contraste ≥ 4,5:1, campo de
formulário com 16px (abaixo disso o iOS dá zoom), nada passando da borda em
320px, `env(safe-area-inset-*)`. Item resolvido recua por cor de texto,
nunca por `opacity` na linha inteira. Div clicável leva
`role="button" tabindex="0"`; Enter/Espaço já são tratados em `js/nav-ui.js`.

Movimento: menos de 0,4s, nunca bloqueia toque, e some com
`prefers-reduced-motion`. Não anime `transform` numa `.pdm-view`: ela vira o
referencial do FAB (`position:fixed`), que pula de lugar. Anime os painéis.

### Navegação (`js/nav-ui.js`)

- **Celular/tablet (< 900px)**: barra inferior `.pdm-dock` com Home, Missões,
  Projetos, Corpo (Dieta, Treinos e Saúde) e **Menu**, que abre `.pdm-nav` em tela
  cheia com as 13 telas. Substituiu a fila de 11 abas rolando pro lado, em que a aba ativa
  podia nem estar visível.
- **Computador (≥ 900px)**: o mesmo `.pdm-nav` vira menu lateral fixo (`--side`),
  com as letras, o caco e o personagem do menu do celular; a pose segue a tela
  (`VIEW_POSES`). **Todo o visual de computador mora na seção "TELA DE
  COMPUTADOR" do CSS, dentro das media queries.** Pedido explícito: mexer na web
  não pode mudar o celular (compare prints antes/depois), e vice-versa.
- **Mosaico** (≥ 1120px): contêiner com `data-masonry` vira colunas; `nav-ui.js`
  mede cada filho e grava `--span`. Painel novo entra sozinho. Página com
  `.pdm-proj-hero` ou `.pdm-session-head` vira ficha fixa à esquerda + conteúdo.
  Não ponha `style.display='block'` num desses: use `''`, senão a grade some.
- **Troca de tela**: `pdmGoto()` continua síncrono. `pdmNavBeforeGoto` guarda a
  posição da tela antiga, que fica `.leaving` por 130 ms enquanto os painéis
  novos entram, com duas lâminas finas (`#pdmWipe`) na frente. `--dir` segue a
  ordem do menu. Só `transform`/`opacity`; nada de cortina cobrindo a tela
  inteira, que era o que parecia um piscar.
- `pdmGoto()` continua sendo o único jeito de trocar de view; ele avisa
  `window.pdmNavOnGoto(view)`. View nova precisa entrar em `VIEW_TITLES` e
  ganhar um botão em `.pdm-nav`.
- O título da tela mora no cabeçalho (`#pdmViewTitle`, letras recortadas);
  não repita o nome dela numa etiqueta no primeiro painel.
- **`.entering`** fica no `.pdm-root` só por 560 ms depois de trocar de tela.
  Toda animação de entrada mora atrás dela: as views são redesenhadas inteiras a
  cada toque, e sem isso a tela pisca.
- **Riscar tem animação** (`pdmPlayDone()`): o dado é salvo na hora, e só o
  redesenho da lista espera 430 ms. Nunca atrase a gravação pela animação.
- Etiqueta curta dentro de uma linha (Agora, Atrasada, Recorde) é `.pdm-tag`.
- **Botão Voltar do Android** desfaz uma camada por vez (modal → menu →
  subpágina → Home) em vez de fechar o app. Um `MutationObserver` na classe dos
  `.pdm-modal-bg` cobre qualquer modal que exista no HTML. Modais que pedem
  decisão sobre os dados (`STICKY_MODALS`: conflito e recuperação) não fecham
  por ele.
- `--dock-h` é a altura da barra: tudo que for `position:fixed` embaixo (FAB,
  toast) soma esse valor.

### Personagem (`js/hero-art.js`, `art/`)

Ilustração do próprio usuário, pedida e enviada por ele, convertida pra três
tons no estilo dos retratos de Persona. É a cara do app, não um mascote
genérico: não troque por outra arte sem ele pedir.

- **Duas camadas**: `heroi-tinta.webp` (preto, branco e contorno) sobre
  `heroi-silhueta.webp`, usada como máscara pintada com `--gold`. Por isso ele
  muda de cor com o tema. `heroi-olhos.webp` é um recorte em alta só pro close
  (ampliar a figura inteira borrava). São ~70 KB no total.
- `pdmArtHtml(variante)` devolve o personagem; a variante só muda tamanho e
  enquadramento (`.pdm-art--menu/face/empty/loading/dialog/level`). Lugar fixo
  no HTML usa `data-art="variante"`.
- **Poses** (`pdmArtHtml(variante, pose)`, feitas a partir da mesma ilustração,
  com aprovação dele): `treino`, `estudo`, `vitoria`, `apontar`, `oculos` são
  animadas (`art/anim-*`, folha de quadros lado a lado trocados por `steps()`,
  parada com movimento reduzido); `bracos`, `comer`, `lista`, `descanso`,
  `relogio` são imagem única (`art/pose-*`). Todas têm as duas camadas, então
  seguem a cor do tema. Arquivo novo entra no `APP_SHELL`.
  Lugares: o menu alterna retrato, `bracos` e `apontar` a cada abertura; `estudo`
  na contagem da prova; `treino` no cartão do próximo treino e no topo da sessão
  (`.pdm-art--lift`, só < 900px: no PC ele já está no menu lateral); `relogio` no
  aviso de treino aberto; `bracos` na lista toda
  riscada; `vitoria`/`oculos` nas faixas e na subida de nível.
- **Onde aparece**: menu, carregamento, cabeçalho e pôster da Home,
  frase do dia (como diálogo), agenda/missões/dieta vazias, subida de
  nível, e o close dos olhos (`pdmShowCutin`) quando a última missão do dia é
  resolvida. **Não** em cada missão: repetido dez vezes por dia, vira estorvo.
- Sempre `aria-hidden` e `pointer-events:none`. Respira e pisca por CSS (as
  pálpebras são um SVG nas coordenadas da imagem); parado quando está fora da
  tela e com `prefers-reduced-motion`.
- Se dia completo e subida de nível caem na mesma ação, o nível espera o close
  terminar (`PDM_CUTIN_MS`).

## Views existentes (não duplicar)

`home` (tela principal — ponto de entrada diário, ver seção própria abaixo;
também hospeda a Frase do dia, que saiu do Passe), `quests` (agenda diária
de missões, tarefas e listas, navegável por dia — não é mais uma lista fixa, gera via
`PdmHM.ensureMissionsForDate`), `habits` (lista de hábitos + CRUD), `goals`
(lista de objetivos + CRUD), `habilidades` (grid de habilidades editável —
tem lugar só dela, pedido explícito do usuário), `pass` (na tela
se chama **Escalada**, nome escolhido pelo usuário; "Battle Pass"/"Passe" só
sobrevive no código e nestas notas: tiers e, embaixo, a lista dos 9 títulos em faixas: `renderTitles()`), `diet` (registro diário de
calorias/macros e evolução do peso — ver seção "Dieta"), `treinos` (fichas, treino em andamento e
evolução), `saude` (exames, indicadores, remédios e lembretes), `projetos` (projetos, planos de estudo e as tarefas deles), `estatisticas` (Estatísticas e
Evolução — resumo, consistência/heatmap, missões, hábitos, objetivos,
habilidades, gamificação, recordes, insights; ver seção própria acima),
`config` (Configurações — Aparência, Sincronização em nuvem, Google Agenda,
IA/Gemini; ver "Configurações (gestão de chaves de API)" abaixo — pedido
explícito do usuário depois de notar que essas configurações estavam
espalhadas e sem jeito fácil de refazer), `perfil` (Perfil/Conquistas — ver
seção "Gamificação"; é a **última** página do menu, pedido explícito do
usuário; o mini-perfil do header, antes um atalho redundante pra Home,
agora aponta pra cá). "Zerar todo o progresso" vive só dentro da view
`perfil` (não é mais global/fixo no fim da página) — se um botão "perigoso"
novo for parecido, mesma regra: fica dentro da view dona dele, não solto
fora de todas. Detalhe/formulário de hábito, missão, objetivo e habilidade
são modais (`pdmHabitFormModal`, `pdmHabitDetailModal`, `pdmMissionModal`,
`pdmGoalFormModal`, `pdmGoalDetailModal`, `pdmSkillFormModal`,
`pdmBodyModal`, `pdmCardioModal`, `pdmExamModal`, `pdmIndicatorModal`, `pdmMedModal`, `pdmDoseModal`, `pdmDietAddModal`, `pdmDietGoalsModal`, `pdmSkillDetailModal` — detalhe de
habilidade individual dentro de Estatísticas, não confundir com
`pdmSkillFormModal`, que é o formulário de criar/editar habilidade em si),
não views próprias — segue o padrão de modal já usado pra foto/tier/
confirmação. Uma feature nova normalmente é uma dessas views/modais, ou uma
seção dentro de uma delas — raramente justifica uma view nova (Perfil,
Habilidades, Dieta, Configurações e Estatísticas foram exceções
deliberadas, pedidas explicitamente pelo usuário). O **Onboarding Inicial**
(ver seção própria acima) é uma categoria à parte: nem view `data-view` nem
modal — um overlay full-screen próprio (`#pdmOnboardingOverlay`) que
aparece por cima de tudo só na primeira vez (ou quando reaberto via
Configurações → Ajuda).

### Configurações (gestão de chaves de API)

Toda integração que depende de uma credencial colada pelo usuário
(`mestre-gcal-client-id`, `mestre-sync-config`, `mestre-gemini-api-key`) tem
um painel próprio na view `config`, além de continuar acessível nos pontos
de uso (ex: status do Google Agenda no cabeçalho da Agenda, "Trocar chave da
IA" dentro do modal de registro de alimento) — os dois caminhos não são
duplicação, são propósitos diferentes: a view `config` é onde você
**gerencia** a credencial em si (configurar pela primeira vez, trocar,
remover), os pontos de uso são onde você **usa** a integração no dia a dia.

- **Toda config precisa dar pra refazer, não só criar uma vez**: cada
  painel (`pdmRenderGCalConfigStatus`/`pdmRenderSyncStatus`/
  `pdmRenderGeminiConfigStatus`) mostra "Configurar X" quando ainda não
  tem nada salvo, e quando já tem, mostra o status + botão pra **trocar**
  (reabre o mesmo modal, agora pré-preenchido com o valor atual — nunca um
  formulário em branco escondendo o que já está salvo) e, quando faz
  sentido (Google Agenda, Gemini), um botão pra **remover** a config por
  completo. Esse padrão nasceu de um bug real: o usuário colou uma chave
  do Gemini errada, e não tinha nenhum jeito de abrir o modal de novo pra
  corrigir (o botão só existia no estado "ainda não configurado") — ficou
  travado. Qualquer config nova precisa nascer já com o caminho de
  "refazer" incluído, não só o de "configurar pela primeira vez".
- `js/gcal.js` ganhou `clearClientId()` especificamente pra isso (antes só
  tinha `setClientId`, sem remover). `PdmDietAI`/`PdmSync` já tinham
  `clearApiKey`/`clearConfig` — só faltava expor na UI.
- `pdmRenderConfig()` (função global, definida no script legado junto de
  `renderAll()`/`renderPass()` — não pertence a um módulo de dados só, é
  agregador cross-cutting dos 4 painéis) é chamado tanto em `pdmGoto('config')`
  quanto dentro de `renderAll()`, mesmo padrão das outras views.
- Aparência e Sincronização **saíram do Perfil** e foram pra cá — o Perfil
  agora é só identidade/progresso (stats, conquistas, zerar progresso), sem
  nenhuma configuração técnica misturada.

Modais empilhados: o modal de confirmação genérico (`pdmConfirmModal`,
usado por `pdmConfirmGeneric()`) precisa ficar **por último no `<body>`**
pra sempre renderizar por cima de qualquer outro modal já aberto (ex:
confirmar exclusão em cima do detalhe do hábito). Se adicionar um modal novo
que pode abrir "por cima" de outro, mesma regra: ordem no DOM = ordem de
empilhamento, não tem `z-index` diferenciado entre eles hoje.

## Como testar antes de entregar

Não há framework de testes automatizados ainda. Para qualquer mudança de UI:
1. Servir localmente: `python3 -m http.server` na raiz do projeto.
2. Abrir com Playwright (`/opt/pw-browsers/chromium`, `NODE_PATH=/opt/node22/lib/node_modules`)
   emulando um device mobile (ex: `devices['Pixel 7']`), navegar pelas views
   afetadas, tirar screenshot e checar visualmente.
3. Se a mudança envolve `STATE`/persistência: marcar uma ação, recarregar a
   página, confirmar que persistiu via `localStorage`.
4. Checar `page.on('pageerror')`/console antes de considerar concluído.

Já existem roteiros prontos (servidor na 8765): `.claude/tools/fluxo-projetos.js`,
`.claude/tools/fluxo-treinos.js`, `.claude/tools/fluxo-saude.js`,
`.claude/tools/fluxo-corpo.js`, `.claude/tools/fluxo-cena.js`, `.claude/tools/fluxo-lembretes.js` e `.claude/tools/fluxo-apk.js` percorrem as telas inteiras e têm que terminar
em "falhas 0 erros []"; `.claude/tools/auditoria-ui.js` mede toque, texto e
contraste (o terceiro argumento é o tamanho da tela, ex. `320x568`);
`.claude/tools/sync/bateria.js` prova que nada se perde.

## Deploy

Sem PR necessário neste fluxo: commit direto no branch
`claude/homepage-menu-background-6k4jtp` (branch padrão do repo) e
`git push` já dispara o deploy automático pro GitHub Pages.
