// Modelos de plano pra quem não quer começar do zero (window.PdmStudyPlans).
// Conteúdo puro: quem cria o projeto é js/projects-data.js.
//
// O repositório é público: aqui só entra roteiro de estudo genérico, nunca
// dado pessoal de quem usa (data de prova, nota, diagnóstico).

(function () {
  const PMP = {
    key: 'pmp', name: 'Certificação PMP', kind: 'estudo', weeks: 16, hint: '16 semanas, 4 simulados com meta, os 3 domínios e um tema ágil por semana',
    title: 'Plano PMP', description: 'Questão antes do conteúdo: o erro mostra o que estudar.',
    icon: 'book', color: 'blue',
    domains: [
      { id: 'dom_pessoas', name: 'Pessoas', weight: 33 },
      { id: 'dom_processos', name: 'Processos', weight: 41 },
      { id: 'dom_negocios', name: 'Negócios', weight: 26 },
    ],
    routine: [
      { minutes: 15, label: 'Refazer de cabeça as regras do caderno: erros de 2, 7 e 21 dias atrás' },
      { minutes: 25, label: '15 questões novas, cronometradas. Antes das alternativas, diga o que a pergunta pede' },
      { minutes: 25, label: 'Autópsia dos erros e dos acertos no chute: por que a certa é certa e a mais tentadora é errada' },
      { minutes: 10, label: 'Valor agregado: uma conta só, dita em voz alta' },
    ],
    // `week` é a etapa (contando do zero) em que o simulado acontece.
    mocks: [
      { title: 'Simulado 1', week: 6, target: 55 },
      { title: 'Simulado 2', week: 8, target: 65 },
      { title: 'Simulado 3', week: 10, target: 70 },
      { title: 'Simulado 4', week: 13, target: 70 },
    ],
    sections: [
      ['Arrumar a casa', ['Confirmar data, idioma e local da prova', 'Escolher o banco de questões e anotar até quando ele vale', 'Ler só a lista das 26 tarefas do conteúdo da prova (45 min)', '40 questões mistas sem estudar antes: é a linha de base', 'Anotar o resultado por domínio']],
      ['Negócios: governança, conformidade e mudança organizacional', ['Governança: quem decide o quê e quando escalar + 15 questões', 'Conformidade + 15 questões', 'Ambiente externo, com IA e sustentabilidade + 15 questões', 'Mudança organizacional: ADKAR e Kotter + 15 questões', 'Valor agregado: só VP, VA e CR', 'Sábado: 45 min de Scrum (papéis, eventos e artefatos) + 50 questões mistas e autópsia']],
      ['Negócios: riscos, mudanças e impedimentos', ['Controle de mudanças: avaliar antes de decidir + 15 questões', 'Risco ou problema? Impedimentos + 15 questões', 'Riscos: identificar, priorizar e responder + 30 questões', 'Melhoria contínua + 15 questões', 'Valor agregado: variações (base zero)', 'Sábado: 45 min de Kanban, fluxo e risco no ágil + 50 questões mistas e autópsia']],
      ['Processos: plano, escopo, cronograma e qualidade', ['Plano integrado e escolha da abordagem + 15 questões', 'Escopo e backlog + 15 questões', 'Cronograma: caminho crítico, folga e compressão + 15 questões', 'Qualidade: garantia e controle + 15 questões', 'Valor agregado: índices (base 1,0)', 'Sábado: 45 min de backlog, estimativa, velocidade e burndown + 50 questões mistas e autópsia']],
      ['Processos: dinheiro, aquisições e valor', ['Finanças: orçamento e as duas reservas + 15 questões', 'Recursos e aquisições: contratos e equidade + 15 questões', 'Entrega de valor e benefícios + 15 questões', 'Status e encerramento + 15 questões', 'Valor agregado: ENT, VNT e IDPT', 'Sábado: 45 min de MVP, priorização por valor e projeto híbrido + 50 questões mistas e autópsia']],
      ['Pessoas: time, conflito e partes interessadas', ['Visão comum e liderança servidora no time ágil + 15 questões', 'Conflito e negociação + 15 questões', 'Partes interessadas: engajar, alinhar e gerir expectativas + 30 questões', 'Comunicação e transferência de conhecimento + 15 questões', 'Listar as 3 tarefas mais fracas até aqui']],
      ['Estudos de caso e simulado 1', ['Um estudo de caso completo, no relógio', 'Escolher entre preditivo, ágil e híbrido + 30 questões', 'Refazer as regras do caderno de erros', 'Sábado: simulado 1, 180 questões em 240 minutos']],
      ['Autópsia do simulado 1', ['Classificar cada erro pela causa no caderno', 'Atacar a tarefa mais fraca', 'Atacar a segunda mais fraca', 'Atacar a terceira mais fraca', 'Sábado: 2 estudos de caso + 60 questões']],
      ['Simulado 2', ['Refazer de cabeça as regras do simulado 1', '30 questões do domínio mais fraco', '2 estudos de caso no relógio', 'Sábado: simulado 2 completo', 'Conferir se a data da prova continua fazendo sentido']],
      ['Autópsia do simulado 2', ['Comparar com o simulado 1: qual causa de erro caiu?', 'Três sessões na tarefa que não melhorou', 'Questões de gráfico: burndown, curva S e matriz de riscos', 'Sábado: 90 questões seguidas, sem pausa']],
      ['Simulado 3', ['Finalistas: 30 questões em que você explica a descartada', 'Valor agregado: 10 contas misturadas', 'Um estudo de caso por dia, em 2 dias', 'Sábado: simulado 3 completo']],
      ['Autópsia do simulado 3', ['Autópsia completa do simulado 3', 'Duas sessões na pior tarefa', 'Sábado: 60 questões mistas']],
      ['Semana leve', ['Três sessões curtas do caderno de erros', 'Explicar em voz alta as 8 tarefas de Negócios', 'Um dia de descanso de verdade']],
      ['Ensaio geral', ['Estudos de caso: 2 no relógio', 'Tarefas ainda abaixo de 60%: 30 questões', 'Preparar documento e trajeto, ou testar o computador', 'Sábado: simulado 4, no horário real da prova']],
      ['Fechar buracos', ['Autópsia do simulado 4', 'Reler só o caderno de erros', '20 questões por dia, no máximo', 'Sábado: 60 questões e parar por aí']],
      ['Afiar e descansar', ['30 minutos do caderno por dia', 'Regras de desempate, sem questão nova', 'Véspera: zero estudo, documento separado, dormir cedo', 'Prova']],
    ],
  };

  const TEMPLATES = [
    PMP,
    {
      key: 'prova', name: 'Prova ou concurso', kind: 'estudo', weeks: 8, hint: '8 semanas, 2 simulados e revisão no fim',
      title: 'Plano de estudo', description: '', icon: 'book', color: 'blue', domains: [],
      routine: [{ minutes: 10, label: 'Revisar o caderno de erros' }, { minutes: 35, label: 'Questões do assunto da semana' }, { minutes: 15, label: 'Entender cada erro' }],
      mocks: [{ title: 'Simulado 1', week: 3, target: 60 }, { title: 'Simulado 2', week: 6, target: 70 }],
      sections: [
        ['Mapa da prova', ['Ler o edital ou o conteúdo da prova', 'Separar os assuntos por peso', 'Resolver uma prova antiga sem estudar: é a linha de base']],
        ['Assunto de maior peso', ['Estudar a teoria essencial', '30 questões', 'Anotar os erros no caderno']],
        ['Segundo assunto de maior peso', ['Estudar a teoria essencial', '30 questões', 'Anotar os erros no caderno']],
        ['Simulado 1', ['Fazer o simulado no tempo real', 'Classificar cada erro pela causa', 'Escolher os 3 pontos mais fracos']],
        ['Pontos fracos', ['Atacar o ponto mais fraco', 'Atacar o segundo', 'Atacar o terceiro']],
        ['Assuntos que faltam', ['Estudar o que ainda não viu', '30 questões mistas', 'Revisar o caderno de erros']],
        ['Simulado 2', ['Fazer o simulado no tempo real', 'Comparar com o primeiro', 'Revisar só o que caiu']],
        ['Reta final', ['Reler o caderno de erros', 'Separar documento e trajeto', 'Descansar na véspera']],
      ],
    },
    {
      key: 'livro', name: 'Aprender um assunto novo', kind: 'estudo', weeks: 4, hint: '4 semanas: entender, praticar, criar e ensinar',
      title: 'Aprender algo novo', description: '', icon: 'pencil', color: 'teal', domains: [], mocks: [],
      routine: [{ minutes: 20, label: 'Estudar um pedaço pequeno' }, { minutes: 20, label: 'Praticar sem olhar' }],
      sections: [
        ['Entender o básico', ['Escolher um livro ou curso só', 'Listar as 10 palavras que mais aparecem', 'Explicar a ideia principal em um parágrafo']],
        ['Praticar', ['Fazer 3 exercícios ou exemplos', 'Anotar onde travou', 'Refazer o que travou']],
        ['Criar algo', ['Escolher um projeto pequeno', 'Fazer a primeira versão', 'Pedir opinião para alguém']],
        ['Ensinar', ['Explicar para outra pessoa', 'Escrever o que ainda não sabe', 'Decidir o próximo passo']],
      ],
    },
  ];

  // Encaixa as etapas entre o começo e a data final, em fatias iguais. Com o
  // prazo cheio cada uma dá 7 dias; com menos tempo, elas encolhem juntas.
  function schedule(template, start, target) {
    const n = template.sections.length;
    const days = start && target ? daysBetween(start, target) + 1 : 0;
    const at = (i) => (days >= n ? addDaysISO(start, Math.floor((i * days) / n)) : null);
    return {
      domains: template.domains, routine: template.routine,
      sections: template.sections.map(([title, tasks], i) => ({
        title, tasks: tasks.map((t) => ({ title: t })),
        start: at(i), end: at(i) ? (i === n - 1 ? target : addDaysISO(at(i + 1), -1)) : null,
      })),
      mocks: (template.mocks || []).map((m) => ({ title: m.title, target: m.target, date: at(m.week) ? addDaysISO(at(m.week + 1) || target, -1) : null, scores: {}, score: null })),
    };
  }
  // Quando começar pra ter o plano inteiro; se já não dá tempo, começa hoje.
  function idealStart(template, target) {
    const ideal = addDaysISO(target, -(template.weeks * 7 - 1));
    return ideal > todayISO() ? ideal : todayISO();
  }

  // Pedido pra IA: sai no mesmo formato de texto que a pessoa pode colar, então
  // não existe um segundo leitor de plano.
  function aiPrompt(subject, start, target) {
    return 'Você monta planos de estudo realistas. Assunto: "' + subject + '". ' +
      (target ? 'O plano começa em ' + start + ' e a data final é ' + target + ' (formato AAAA-MM-DD). ' : 'Não há data final; faça 4 a 8 semanas. ') +
      'Responda SOMENTE com um JSON no formato {"title": "título curto", "sections": [{"title": "tema da semana", "tasks": ["tarefa concreta", "..."]}]}. ' +
      'Uma seção por semana, no máximo 20 seções, de 3 a 6 tarefas por seção. Cada tarefa precisa caber em um dia e dizer o que fazer, ' +
      'não só o assunto. Inclua prática, revisão e, se for prova, simulados. Escreva em português do Brasil.';
  }
  function fromAi(json) {
    const sections = (json && Array.isArray(json.sections) ? json.sections : [])
      .filter((s) => s && s.title && Array.isArray(s.tasks))
      .map((s) => [String(s.title), s.tasks.filter(Boolean).map(String)]);
    return sections.length ? { title: String(json.title || ''), sections, domains: [], routine: [], mocks: [], weeks: sections.length } : null;
  }

  window.PdmStudyPlans = { TEMPLATES, schedule, idealStart, aiPrompt, fromAi };
})();
