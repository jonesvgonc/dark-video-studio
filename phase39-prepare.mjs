import { mkdirSync, writeFileSync } from "node:fs";
const base = "D:/Codex/Validation/phase39-documentary";
mkdirSync(`${base}/inputs`, { recursive: true });
const sources = [
  { id: "library-of-congress-brazil-wwii", title: "Brazil in World War II", publisher: "Library of Congress", url: "https://guides.loc.gov/brazil-us-relations/brazil-world-war-ii", accessedOn: "2026-12-12", reliability: "high" },
  { id: "brazilian-army-feb", title: "A FEB — Força Expedicionária Brasileira", publisher: "Exército Brasileiro", url: "https://www.gov.br/fosorio/pt-br/assuntos/acontecimentos/a-feb-forca-expedicionaria-brasileira", accessedOn: "2026-12-12", reliability: "high" },
];
const rows = [
  ["neutrality", "signal", "neutrality", "A política externa brasileira buscou preservar neutralidade e margem de manobra antes da entrada na guerra", "Neutralidade como estratégia", "Antes do alinhamento militar, o governo brasileiro equilibrava interesses internos, comércio e relações com potências rivais.", "library-of-congress-brazil-wwii"],
  ["industrial-bargain", "record", "steel-agreement", "Em 1940, um acordo ligado aos Estados Unidos viabilizou apoio para a siderurgia brasileira em Volta Redonda", "Aço e diplomacia", "A aproximação com Washington foi também uma negociação econômica e industrial, não apenas militar.", "library-of-congress-brazil-wwii"],
  ["north-atlantic", "earth", "geography", "A posição do Nordeste brasileiro tornou o país estratégico para rotas aéreas entre as Américas e a África", "O mapa muda a guerra", "A localização do Nordeste deu valor estratégico à cooperação no Atlântico Sul.", "library-of-congress-brazil-wwii"],
  ["airfield", "departure", "airfield", "O aeródromo de Parnamirim, próximo a Natal, serviu ao esforço aliado no Atlântico", "Uma ponte aérea", "A infraestrutura no Nordeste sustentou a circulação aérea aliada em uma região decisiva para cruzar o Atlântico.", "library-of-congress-brazil-wwii"],
  ["axis-break", "signal", "axis-relations", "Em 28 de janeiro de 1942, o Brasil rompeu relações diplomáticas com as potências do Eixo", "Uma decisão pública", "O rompimento marcou uma mudança diplomática clara, embora a participação militar ainda estivesse por ser organizada.", "library-of-congress-brazil-wwii"],
  ["ship-attacks", "sound", "shipping-attacks", "Ataques de submarinos do Eixo afundaram cinco navios brasileiros ao largo da Bahia", "A guerra chega ao litoral", "Os ataques aproximaram o conflito da vida cotidiana e aumentaram a pressão por uma resposta nacional.", "library-of-congress-brazil-wwii"],
  ["war-declaration", "signal", "war-declaration", "O Brasil declarou guerra às potências do Eixo em agosto de 1942", "Da diplomacia à guerra", "A declaração transformou a ruptura diplomática em estado de guerra e abriu uma nova etapa de mobilização.", "library-of-congress-brazil-wwii"],
  ["feb-creation", "departure", "feb-formation", "A Força Expedicionária Brasileira foi organizada para combater no teatro italiano", "Nasce a FEB", "A força reuniu militares para uma campanha distante, exigindo treinamento, equipamento e integração a um comando aliado.", "brazilian-army-feb"],
  ["first-echelon", "departure", "first-echelon", "O primeiro escalão da FEB embarcou para a Itália em julho de 1944", "Uma viagem sem retorno imediato", "O embarque deu forma concreta à decisão de enviar tropas para uma campanha do outro lado do oceano.", "brazilian-army-feb"],
  ["campaign-entry", "departure", "campaign-entry", "A FEB entrou na campanha italiana em julho de 1944", "Chegada ao teatro de operações", "A chegada não significou uma batalha isolada: os brasileiros foram incorporados a uma frente aliada em terreno montanhoso.", "library-of-congress-brazil-wwii"],
  ["allied-command", "signal", "allied-command", "A FEB atuou integrada ao IV Corpo do Quinto Exército dos Estados Unidos", "Uma força integrada", "A integração ao comando aliado exigia comunicação, planejamento e logística entre exércitos distintos.", "library-of-congress-brazil-wwii"],
  ["mountain-terrain", "earth", "italian-terrain", "A campanha brasileira ocorreu em terreno montanhoso e sob clima rigoroso do inverno italiano", "O terreno como adversário", "Nos Apeninos, estradas estreitas, frio e elevações alteravam o ritmo das operações.", "brazilian-army-feb"],
  ["monte-castello", "departure", "monte-castello", "Monte Castello tornou-se uma das operações mais conhecidas da FEB na Itália", "Uma posição disputada", "A luta pela posição entrou na memória pública brasileira e passou a representar a atuação da FEB.", "brazilian-army-feb"],
  ["montese", "departure", "montese", "Montese foi outro combate importante da atuação brasileira na Itália", "Uma cidade na linha de frente", "A experiência não se resume a uma montanha: a progressão aliada envolveu localidades, estradas e posições diferentes.", "brazilian-army-feb"],
  ["fornovo", "signal", "fornovo", "Em Fornovo di Taro, unidades brasileiras participaram da rendição de forças alemãs em abril de 1945", "O fim da campanha", "O episódio é lembrado como um desfecho importante da campanha terrestre brasileira na Itália.", "brazilian-army-feb"],
  ["return", "departure", "return-home", "A FEB retornou ao Brasil em 1945 e foi desmobilizada", "Voltar também exige adaptação", "O retorno encerrou a campanha, mas trouxe o desafio de reintegrar militares à vida civil.", "library-of-congress-brazil-wwii"],
  ["postwar", "record", "postwar-context", "A participação na guerra destacou a tensão entre lutar ao lado das democracias no exterior e manter uma ditadura no Brasil", "A contradição política", "A guerra expôs o contraste entre o combate brasileiro na Europa e o Estado Novo no país.", "library-of-congress-brazil-wwii"],
  ["legacy", "earth", "memory", "A memória da FEB permaneceu em monumentos, associações de veteranos e narrativas públicas brasileiras", "A memória depois da guerra", "O legado também está na forma como a sociedade lembra uma experiência distante e complexa.", "brazilian-army-feb"],
];
const facts = rows.map(([id, motif, key, value, heading, copy, sourceId]) => ({ id, motif, key, value, sourceIds: [sourceId], status: "verified", heading: { pt: heading, en: heading, es: heading }, copy: { pt: copy, en: copy, es: copy } }));
const coverageAreas = [
  { id: "diplomacy", title: "Neutralidade, diplomacia e economia", factIds: ["neutrality", "industrial-bargain", "axis-break", "war-declaration"] },
  { id: "atlantic", title: "Atlântico, Nordeste e infraestrutura", factIds: ["north-atlantic", "airfield", "ship-attacks"] },
  { id: "expedition", title: "Formação e envio da FEB", factIds: ["feb-creation", "first-echelon", "campaign-entry", "allied-command"] },
  { id: "campaign", title: "Campanha italiana", factIds: ["mountain-terrain", "monte-castello", "montese", "fornovo"] },
  { id: "return", title: "Retorno, política e memória", factIds: ["return", "postwar", "legacy"] },
];
const supportingContext = [
  { id: "geopolitical-context", title: "Contexto geopolítico", sourceIds: [sources[0].id], copy: { pt: "A política brasileira combinava pragmatismo econômico, negociação diplomática e cálculo estratégico diante da guerra.", en: "Brazilian policy combined economic pragmatism, diplomacy and strategic calculation.", es: "La política brasileña combinaba pragmatismo económico, diplomacia y cálculo estratégico." } },
  { id: "contradiction-context", title: "Contradição política", sourceIds: [sources[0].id], copy: { pt: "A participação ao lado dos Aliados conviveu com o Estado Novo, uma tensão política que ajuda a entender o período.", en: "Brazil fought alongside the Allies while under the Estado Novo regime.", es: "Brasil luchó junto a los Aliados bajo el régimen del Estado Novo." } },
];
const catalog = { topics: [{ aliases: ["Brasil na Segunda Guerra Mundial", "participação do Brasil na Segunda Guerra Mundial", "Brazil World War II"], sources, facts, supportingContext, coverageAreas, conflictDecisions: [] }] };
writeFileSync(`${base}/inputs/research-catalog.json`, JSON.stringify(catalog, null, 2) + "\n", "utf8");
const config = {
  id: "brasil-segunda-guerra-phase39", topic: "A participação do Brasil na Segunda Guerra Mundial", language: "pt", duration: 600, fps: 30,
  audience: "Público brasileiro interessado em história", style: "cinematic", catalog: `${base}/inputs/research-catalog.json`, researchReviewPolicy: "balanced",
  researchAssessment: { preferredFactCount: 12 }, scriptTemplate: { templateId: "historical-documentary", targetDurationSeconds: 600, speakingRateWpm: 125 },
  renderAuthorization: "authorized-direct-final",
  providers: { llm: "gemini", search: "catalog", tts: "piper", voice: "pt_BR-cadu-medium", image: "comfyui", comfyuiEndpoint: "http://127.0.0.1:8188",
    comfyuiCheckpoint: "v1-5-pruned-emaonly-fp16.safetensors", comfyui: { endpoint: "http://127.0.0.1:8188", checkpoint: "v1-5-pruned-emaonly-fp16.safetensors", resolution: "preview", steps: 16, cfg: 6.5, sampler: "euler", scheduler: "normal", generationConcurrency: 1 }, transcription: "faster-whisper" },
  visualSource: { policy: "GeneratedAssetsOnly", ordering: "Storyboard", allowReuse: true, generateGapAssets: false },
  visualBible: { artDirection: "Reconstituições históricas editoriais, sem aparência de fotografia de arquivo autêntica; uniformes, veículos e cenários plausíveis da Segunda Guerra, composição documental cinematográfica.", colorPalette: ["verde oliva", "cinza aço", "azul atlântico", "ocre terra"], lightingStyle: "Luz natural dramática, fumaça atmosférica moderada e contraste legível.", cameraStyle: "Enquadramentos documentais variados, profundidade natural, movimentos lentos e discretos.", historicalPeriod: "1939–1945, Brasil e campanha italiana", environments: ["portos do Nordeste brasileiro", "aeródromo de Parnamirim", "Atlântico Sul", "Apeninos italianos no inverno", "cidades italianas danificadas"], recurringCharacters: ["soldados brasileiros da FEB com uniformes historicamente plausíveis, sem retratos de pessoas específicas"], consistencyRequirements: ["Não apresentar imagens geradas como fotografias históricas autênticas.", "Manter reconstituição coerente com 1939–1945.", "Evitar brasões ou símbolos gerados ilegíveis."], negativePromptRules: ["sem texto legível", "sem marcas d’água", "sem aparência de videogame", "sem símbolos nazistas em destaque", "sem membros ou armas deformadas"] },
  audioProduction: { transcriptionLanguage: "pt", transcriptionProfile: "balanced", transcriptionBeamSize: 5, visualMinSeconds: 4, visualTargetSeconds: 8, visualMaxSeconds: 15 },
};
writeFileSync(`${base}/inputs/project-config.json`, JSON.stringify(config, null, 2) + "\n", "utf8");
const script = `## Neutralidade em um mundo em guerra
Quando a Segunda Guerra Mundial começou na Europa, em setembro de 1939, o Brasil não entrou imediatamente no conflito. O governo de Getúlio Vargas procurava preservar espaço de negociação. O país tinha relações comerciais com diferentes potências, necessidades de industrialização e uma posição estratégica que logo chamaria atenção dos Estados Unidos e da Alemanha. A política brasileira era pragmática: observar o rumo da guerra, defender interesses nacionais e evitar uma escolha que pudesse limitar suas opções cedo demais.

Essa neutralidade não significava distância completa. O Atlântico Sul era uma rota importante entre as Américas e a África. Para os Aliados, o litoral nordestino brasileiro oferecia uma ponte aérea e marítima de grande valor. Para o Brasil, negociar esse papel estratégico podia trazer investimentos, equipamento e influência. A guerra, portanto, atravessava a política brasileira antes de aparecer nos campos de batalha.

## Aço, bases e uma aproximação decisiva
Em 1940, as negociações com os Estados Unidos ajudaram a viabilizar o projeto siderúrgico de Volta Redonda. A siderurgia era parte de um objetivo mais amplo: construir capacidade industrial própria. Ao mesmo tempo, a cooperação no Nordeste ganhou peso. O aeródromo de Parnamirim, perto de Natal, tornou-se uma peça importante da circulação aérea aliada pelo Atlântico.

O Brasil negociava infraestrutura e desenvolvimento; os Estados Unidos buscavam segurança para rotas vitais. Esse acordo de interesses mudou o relacionamento entre os dois países. Do Nordeste, a travessia até a África era mais direta do que a partir de outros pontos das Américas. A geografia transformou o Brasil em parceiro estratégico, ainda que a população acompanhasse uma guerra que parecia distante.

Essa parceria não deve ser vista como uma decisão simples ou inevitável. O governo brasileiro conduzia negociações em um momento de incerteza internacional e buscava obter vantagens para projetos nacionais. A aproximação com os Estados Unidos cresceu por etapas, ligada a interesses concretos e à mudança da situação militar. Em vez de uma virada instantânea, houve um processo no qual diplomacia, economia e segurança do Atlântico se influenciaram mutuamente.

## A ruptura diplomática e o preço da guerra
Em janeiro de 1942, na Conferência do Rio, o Brasil rompeu relações diplomáticas com as potências do Eixo. A decisão aproximou o país dos Aliados, mas também aumentou os riscos. Submarinos alemães e italianos atacaram navios mercantes brasileiros. Cinco embarcações foram afundadas ao largo da Bahia, segundo a Library of Congress.

Os ataques trouxeram a guerra para a costa brasileira. Não eram apenas notícias estrangeiras: afetavam marinheiros, famílias, comércio e a segurança das rotas. A pressão pública por uma resposta cresceu. Em agosto de 1942, o Brasil declarou guerra às potências do Eixo. A partir daí, a pergunta deixou de ser se o país participaria e passou a ser como essa participação seria organizada.

Também é importante separar etapas diferentes. Romper relações diplomáticas não era o mesmo que declarar guerra; declarar guerra não era o mesmo que enviar tropas; e embarcar uma força não significava que ela já estivesse pronta para combater. Cada decisão exigia preparação política e material. Essa sequência ajuda a entender por que a presença brasileira no campo de batalha só se concretizou anos depois do início da guerra na Europa.

## Da declaração à Força Expedicionária
Declarar guerra era uma decisão política; mobilizar uma força capaz de operar na Europa era um desafio militar. A Força Expedicionária Brasileira, a FEB, foi organizada para atuar na campanha italiana. Seus integrantes precisaram treinar, adaptar procedimentos, receber equipamentos e trabalhar em conjunto com forças aliadas. A escala logística era imensa para um país que nunca havia enviado uma unidade daquele porte a um teatro de guerra tão distante.

O primeiro escalão embarcou em julho de 1944. A travessia separava os militares de suas rotinas e os levava a um ambiente desconhecido. A chegada não produziu uma batalha imediata que resumisse toda a experiência. A FEB foi integrada ao IV Corpo do Quinto Exército dos Estados Unidos. Isso significava aprender uma cadeia de comando, coordenar comunicação e operar com aliados de idiomas e experiências diferentes.

O intervalo entre a declaração de guerra e o embarque foi preenchido por organização. Uma força expedicionária precisava reunir unidades, padronizar comunicações, treinar procedimentos e depender de linhas de abastecimento que cruzavam o oceano. O processo também exigia cooperação entre instituições brasileiras e aliadas. A dimensão humana dessa preparação costuma aparecer menos nas imagens de combate, mas ela explica como uma decisão diplomática pôde se transformar em presença militar real.

## Os Apeninos: clima, relevo e combate
A campanha italiana era moldada por montanhas, estradas estreitas e posições elevadas. No inverno, o frio e o terreno tornavam o movimento difícil. Em uma guerra de mapas, uma encosta podia controlar o acesso a uma estrada; uma cidade podia abrir ou fechar o caminho para a próxima posição. Para as tropas, cada avanço dependia de reconhecimento, abastecimento e coordenação com unidades vizinhas.

Monte Castello tornou-se um dos nomes mais associados à FEB. A memória popular muitas vezes transforma uma campanha longa em uma sequência de batalhas emblemáticas, mas a realidade era mais extensa. A atuação brasileira também passou por Montese e por outros pontos do avanço aliado. Em vez de imaginar uma marcha simples, é preciso visualizar uma frente em que as condições do terreno e a resistência inimiga mudavam o ritmo de cada operação.

Os soldados brasileiros não estavam isolados. Artilharia, transporte, comunicações e apoio médico ligavam as unidades a uma estrutura maior. A experiência de combate foi também uma experiência de integração. O desempenho de uma força dependia tanto do que acontecia na linha de frente quanto da capacidade de manter suprimentos e informações circulando.

Por isso, a campanha não pode ser reduzida a uma disputa de coragem individual. O clima, as estradas, a coordenação e a disponibilidade de apoio moldavam cada operação. Uma posição conquistada precisava ser abastecida e conectada ao restante da frente. A história militar fica mais clara quando observamos tanto os objetivos no mapa quanto os meios que permitiam às unidades avançar e permanecer ali.

## Fornovo e o encerramento da campanha
Em abril de 1945, quando a guerra na Itália se aproximava do fim, unidades brasileiras participaram dos acontecimentos em Fornovo di Taro, episódio lembrado como um desfecho importante da campanha terrestre da FEB. A guerra não terminou em um único gesto nem apagou o que havia acontecido antes. O caminho até ali incluía meses de treinamento, deslocamentos e operações em diferentes localidades.

A campanha ajuda a entender por que a participação brasileira teve significado além do tamanho numérico de suas forças. O país enviou tropas para combater diretamente ao lado dos Aliados e assumiu responsabilidades que antes pareciam remotas. Ao mesmo tempo, a FEB dependia de uma coalizão muito maior, com recursos, planejamento e unidades de vários países.

## A contradição política e o retorno
A participação brasileira carregava uma contradição evidente. No exterior, soldados combatiam regimes autoritários ao lado dos Aliados. No Brasil, o Estado Novo mantinha uma ditadura. Essa tensão não explica tudo, mas ajuda a compreender por que a guerra também reverberou na política interna. A experiência de lutar em nome da democracia tornou mais visível a pergunta sobre a vida política que aguardava os militares quando retornassem.

A FEB voltou ao Brasil em 1945 e foi desmobilizada. O retorno significou o fim da campanha, mas também o início de outra adaptação: reintegrar os militares à vida civil, lidar com lembranças do combate e decidir como contar aquela experiência. A memória da FEB permaneceu em monumentos, associações de veteranos e narrativas públicas.

O que cada sociedade escolhe recordar também muda com o tempo. Monumentos e associações preservam nomes e experiências, mas uma leitura histórica pode acrescentar contexto: as alianças, as contradições políticas, as tarefas de apoio e a dependência de forças maiores. Lembrar a FEB não exige transformar todo episódio em mito; exige reconhecer as realizações sem apagar as circunstâncias e os limites da campanha.

## O que significa a participação brasileira
A participação do Brasil na Segunda Guerra não cabe em uma única cena. Ela começou com uma política de neutralidade e negociação, passou por acordos econômicos e pela importância estratégica do Atlântico, mudou com o rompimento diplomático e os ataques a navios, e chegou ao envio da FEB para a Itália.

Essa trajetória também revela limites e contradições. A FEB combateu dentro de uma força aliada muito maior. Os números exatos de efetivo e baixas variam conforme as definições e não são necessários para compreender o sentido da campanha; por isso, este relato não os reduz a uma estatística única. O essencial é acompanhar como decisões diplomáticas criaram compromissos militares e como uma força brasileira enfrentou a distância, a logística e o relevo de uma guerra europeia.

Quando pensamos na FEB hoje, podemos lembrar tanto as operações conhecidas quanto o trabalho cotidiano que as tornou possíveis. Portos, aeródromos, navios, estradas e comunicações formaram a infraestrutura invisível da participação brasileira. A história, vista desse modo, não é somente a de homens marchando em uma montanha. É a história de um país que precisou escolher como se posicionar, transformar essa escolha em capacidade de ação e depois conviver com as consequências.

A pergunta que fica não é apenas por que o Brasil entrou na guerra, mas como a guerra mudou o lugar do país no mundo e a maneira como os brasileiros passaram a discutir democracia, soberania e memória. A resposta não está em uma só batalha. Ela aparece no percurso inteiro: da neutralidade à aliança, da negociação à mobilização, e do campo de batalha ao retorno para casa.
`;
writeFileSync(`${base}/inputs/script-reference.txt`, script, "utf8");
console.log(`Prepared isolated Phase 3.9 documentary inputs at ${base}/inputs`);
