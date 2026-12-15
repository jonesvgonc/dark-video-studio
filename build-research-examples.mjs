import {mkdirSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
const dir=fileURLToPath(new URL("./projects/",import.meta.url));
mkdirSync(dir,{recursive:true});
const source=(id,title,publisher,url)=>({id,title,publisher,url,accessedOn:"2026-12-15",reliability:"high"});
const write=(name,aliases,sources,rows)=>{
 const facts=rows.map(([id,motif,src,pt,en,es])=>({id,key:id,motif,value:en,sourceIds:[src],status:"verified",heading:{pt:pt.split(" ").slice(0,4).join(" "),en:en.split(" ").slice(0,4).join(" "),es:es.split(" ").slice(0,4).join(" ")},copy:{pt,en,es}}));
 const groups = {
   "heroes-comics": [
     [["Superman","Clark Kent","Kal-El"],["dc-superman"]],
     [["Batman","Bruce Wayne"],["dc-batman"]],
     [["Spider-Man","Homem-Aranha","Peter Parker"],["marvel-lee"]],
   ],
   "football-clubs": [
     [["Palmeiras"],["palmeiras-guide","palmeiras-report"]],
     [["Real Madrid"],["uefa-madrid","uefa-final"]],
     [["Corinthians"],["fifa-corinthians"]],
     [["Flamengo"],["fla-statute"]],
   ],
   "modern-wars": [
     [["Primeira Guerra Mundial","World War I"],["ushmm-wwi"]],
     [["Segunda Guerra Mundial","World War II"],["ushmm-wwii"]],
     [["Guerra da Coreia","Korean War"],["state-korea","un-korea"]],
     [["Guerra do Vietnã","Vietnam War"],["state-vietnam"]],
     [["Guerra do Golfo","Gulf War"],["un-iraq"]],
   ],
 }[name];
 const topics = groups ? groups.map(([names, ids]) => ({
   aliases: names, sources: sources.filter(s => ids.includes(s.id)),
   facts: facts.filter(f => f.sourceIds.some(id => ids.includes(id))),
 })) : [{aliases,sources,facts}];
 writeFileSync(dir+name+".json",JSON.stringify({topics},null,2)+"\n");
};
const n="https://science.nasa.gov/mission/voyager/";
write("research-catalog",["Voyager","Golden Record","Disco de Ouro"],[
source("nasa-contents","Golden Record Contents","NASA",n+"golden-record-contents/"),
source("nasa-cover","Golden Record Cover","NASA",n+"golden-record-cover/"),
source("nasa-mission","Voyager","NASA",n),
source("nasa-making","Making of the Golden Record","NASA",n+"making-of-the-golden-record/"),
source("nasa-greetings","Golden Record Greetings","NASA",n+"golden-record-contents/greetings/")
],[
["launch","departure","nasa-mission","As sondas Voyager foram lançadas em 1977.","The Voyager spacecraft launched in 1977.","Las sondas Voyager despegaron en 1977."],
["record","record","nasa-contents","Cada sonda levou um disco fonográfico banhado a ouro.","Each spacecraft carried a gold-plated phonograph record.","Cada sonda llevó un disco fonográfico dorado."],
["committee","signal","nasa-contents","Um comitê presidido por Carl Sagan selecionou o conteúdo.","A committee chaired by Carl Sagan selected the contents.","Un comité presidido por Carl Sagan seleccionó el contenido."],
["pictures","record","nasa-contents","O disco reúne 115 imagens em formato analógico.","The record contains 115 images encoded in analog form.","El disco contiene 115 imágenes analógicas."],
["greetings","sound","nasa-greetings","As saudações representam 55 idiomas.","The greetings represent 55 languages.","Los saludos representan 55 idiomas."],
["nature","sound","nasa-contents","O disco inclui sons de vento, trovões, aves e baleias.","The record includes wind, thunder, birds and whales.","El disco incluye viento, truenos, aves y ballenas."],
["music","sound","nasa-contents","A música reúne tradições de culturas e épocas diferentes.","The music draws on different cultures and eras.","La música reúne culturas y épocas diferentes."],
["messages","signal","nasa-contents","O disco inclui mensagens impressas de Carter e Waldheim.","The record includes printed messages from Carter and Waldheim.","El disco incluye mensajes impresos de Carter y Waldheim."],
["copper","record","nasa-making","O disco é feito de cobre recoberto de ouro.","The record is made of gold-plated copper.","El disco es de cobre recubierto de oro."],
["cover","record","nasa-making","Uma cobertura de alumínio protege o disco.","An aluminum cover protects the record.","Una cubierta de aluminio protege el disco."],
["stylus","record","nasa-cover","O desenho da capa mostra a posição inicial da agulha.","The cover drawing shows the stylus starting position.","El dibujo muestra la posición inicial de la aguja."],
["rotation","pulsars","nasa-cover","A capa indica o tempo de rotação em unidades ligadas ao hidrogênio.","The cover expresses rotation time in units tied to hydrogen.","La cubierta expresa la rotación en unidades ligadas al hidrógeno."],
["map","pulsars","nasa-cover","Um mapa situa o Sistema Solar em relação a 14 pulsares.","A map locates the Solar System relative to 14 pulsars.","Un mapa sitúa el Sistema Solar respecto a 14 púlsares."],
["picture-key","pulsars","nasa-cover","Um círculo na primeira imagem ajuda a conferir as proporções.","A circle in the first image helps check the proportions.","Un círculo en la primera imagen ayuda a comprobar las proporciones."],
["uranium","pulsars","nasa-cover","A cobertura contém urânio-238 para ajudar a estimar o tempo decorrido.","The cover carries uranium-238 to help estimate elapsed time.","La cubierta contiene uranio-238 para estimar el tiempo transcurrido."],
["boundary","earth","nasa-mission","A Voyager 1 alcançou a fronteira interestelar em 2012 e a Voyager 2 em 2018.","Voyager 1 reached the interstellar boundary in 2012 and Voyager 2 in 2018.","Voyager 1 alcanzó la frontera interestelar en 2012 y Voyager 2 en 2018."]
]);
write("heroes-comics",["Superman","Batman","Spider-Man","Homem-Aranha","heróis dos quadrinhos"],[
source("dc-superman","Superman","DC","https://www.dc.com/characters/superman"),
source("dc-batman","Batman","DC","https://www.dc.com/characters/batman"),
source("marvel-lee","Stan Lee reading list","Marvel","https://share.marvel.com/comics/discover/546/stan-lee")
],[
["superman-debut","record","dc-superman","Superman estreou em Action Comics nº 1, em 1938.","Superman debuted in Action Comics #1 in 1938.","Superman debutó en Action Comics nº 1 en 1938."],
["superman-identity","signal","dc-superman","Clark Kent e Kal-El são identidades associadas ao Superman.","Clark Kent and Kal-El are identities associated with Superman.","Clark Kent y Kal-El son identidades asociadas a Superman."],
["superman-city","earth","dc-superman","Superman atua em Metrópolis e trabalha como repórter.","Superman operates in Metropolis and works as a reporter.","Superman actúa en Metrópolis y trabaja como reportero."],
["batman-debut","record","dc-batman","Batman apareceu em Detective Comics nº 27, em 1939.","Batman first appeared in Detective Comics #27 in 1939.","Batman apareció en Detective Comics nº 27 en 1939."],
["batman-identity","signal","dc-batman","Bruce Wayne é a identidade civil de Batman.","Bruce Wayne is Batman's civilian identity.","Bruce Wayne es la identidad civil de Batman."],
["batman-city","earth","dc-batman","Gotham City é a base de Batman.","Gotham City is Batman's base.","Gotham City es la base de Batman."],
["spider-debut","record","marvel-lee","Peter Parker apareceu em Amazing Fantasy nº 15, de 1962.","Peter Parker appeared in Amazing Fantasy #15 in 1962.","Peter Parker apareció en Amazing Fantasy nº 15 en 1962."],
["spider-origin","signal","marvel-lee","Na origem, uma aranha radioativa dá poderes a Peter Parker.","In his origin story, a radioactive spider gives Peter Parker powers.","En su origen, una araña radiactiva da poderes a Peter Parker."]
]);
write("football-clubs",["Palmeiras","Real Madrid","Corinthians","Flamengo","clubes de futebol"],[
source("palmeiras-guide","Guia de identidade visual","Palmeiras","https://www.palmeiras.com.br/upload/guiaidentidadevisualsep.pdf"),
source("palmeiras-report","Relatório 2021","Palmeiras","https://www.palmeiras.com.br/wp-content/uploads/2023/01/Relatorio-2021.pdf"),
source("uefa-madrid","Madrid celebrate first 100 years","UEFA","https://www.uefa.com/news-media/news/0183-0f84385c57fe-3c1fd490e0e9-1000--madrid-celebrate-first-100-years/"),
source("uefa-final","Madrid's dynasty begins","UEFA","https://www.uefa.com/uefachampionsleague/news/021f-0e8ff6a59488-11757c2bbc94-1000--legendary-moments-madrid-s-dynasty-begins/"),
source("fifa-corinthians","Cassio inspires Corinthians to title","FIFA","https://www.fifa.com/en/tournaments/mens/fifa-club-world-cup/saudi-arabia-2023/articles/cassio-corinthians-chelsea-heroics-2012"),
source("fla-statute","Estatuto do clube","Flamengo","https://images.flamengo.com.br/public/arquivos/transparencia/38/1685055648022.pdf")
],[
["palmeiras-founded","departure","palmeiras-guide","O Palmeiras foi fundado em 26 de agosto de 1914 como Palestra Italia.","Palmeiras was founded on 26 August 1914 as Palestra Italia.","Palmeiras se fundó el 26 de agosto de 1914 como Palestra Italia."],
["palmeiras-crest","record","palmeiras-guide","Em 1942, o escudo passou a usar a letra P sobre fundo verde.","In 1942 the crest adopted a P on a green background.","En 1942 el escudo adoptó una P sobre fondo verde."],
["palmeiras-state","signal","palmeiras-report","O primeiro título paulista do clube veio em 1920.","The club won its first São Paulo state title in 1920.","El club ganó su primer título estadual en 1920."],
["palmeiras-2020","record","palmeiras-report","Na temporada de 2020, o Palmeiras conquistou Paulista, Copa do Brasil e Libertadores.","In the 2020 season Palmeiras won the state league, Brazilian Cup and Libertadores.","En la temporada 2020 Palmeiras ganó el estadual, la Copa de Brasil y la Libertadores."],
["madrid-founded","departure","uefa-madrid","O clube de Madrid foi fundado em março de 1902.","The Madrid club was founded in March 1902.","El club de Madrid se fundó en marzo de 1902."],
["madrid-white","record","uefa-madrid","Segundo a UEFA, o uniforme branco foi inspirado no Corinthians de Londres.","UEFA traces the white colours to inspiration from London's Corinthians.","La UEFA atribuye los colores blancos al Corinthians de Londres."],
["madrid-title","signal","uefa-madrid","O primeiro título espanhol do Madrid veio em 1931.","Madrid won its first Spanish league title in 1931.","Madrid ganó su primer título español en 1931."],
["madrid-europe","record","uefa-final","O Real Madrid venceu a final europeia inaugural em 1956.","Real Madrid won the inaugural European final in 1956.","El Real Madrid ganó la final europea inaugural en 1956."],
["corinthians-final","signal","fifa-corinthians","O Corinthians venceu o Chelsea por 1 a 0 na final mundial de clubes de 2012.","Corinthians beat Chelsea 1–0 in the 2012 Club World Cup final.","Corinthians venció al Chelsea por 1 a 0 en la final mundial de clubes de 2012."],
["corinthians-goal","record","fifa-corinthians","Paolo Guerrero marcou o único gol daquela final.","Paolo Guerrero scored the only goal in that final.","Paolo Guerrero marcó el único gol de aquella final."],
["flamengo-founded","departure","fla-statute","O Flamengo foi fundado em 15 de novembro de 1895.","Flamengo was founded on 15 November 1895.","Flamengo se fundó el 15 de noviembre de 1895."]
]);
write("modern-wars",["Primeira Guerra Mundial","Segunda Guerra Mundial","Guerra da Coreia","Guerra do Vietnã","Guerra do Golfo","World War I","World War II","Korean War","Vietnam War","Gulf War"],[
source("ushmm-wwi","World War I","US Holocaust Memorial Museum","https://encyclopedia.ushmm.org/content/en/article/world-war-i"),
source("ushmm-wwii","World War II: Key Dates","US Holocaust Memorial Museum","https://encyclopedia.ushmm.org/content/en/article/the-holocaust-and-world-war-ii-key-dates?series=7"),
source("state-korea","Korean War and Japan's Recovery","US Department of State","https://history.state.gov/milestones/1945-1952/korean-war"),
source("state-vietnam","Ending the Vietnam War","US Department of State","https://history.state.gov/milestones/1969-1976/ending-vietnam"),
source("un-iraq","Iraq chronology","United Nations","https://digitallibrary.un.org/record/503768/files/Iraq_DS.pdf"),
source("un-korea","Agreement Concerning a Military Armistice in Korea","United Nations","https://peacemaker.un.org/en/node/9209")
],[
["wwi-period","departure","ushmm-wwi","A Primeira Guerra Mundial ocorreu entre 1914 e 1918.","World War I lasted from 1914 to 1918.","La Primera Guerra Mundial ocurrió entre 1914 y 1918."],
["versailles","record","ushmm-wwi","O tratado de Versalhes de 1919 impôs perdas territoriais à Alemanha.","The 1919 Treaty of Versailles imposed territorial losses on Germany.","El tratado de Versalles de 1919 impuso pérdidas territoriales a Alemania."],
["wwii-poland","departure","ushmm-wwii","A invasão alemã da Polônia em setembro de 1939 iniciou a guerra na Europa.","Germany's invasion of Poland in September 1939 began the war in Europe.","La invasión alemana de Polonia en septiembre de 1939 inició la guerra en Europa."],
["wwii-normandy","earth","ushmm-wwii","Em julho de 1944, forças anglo-americanas avançaram a partir da Normandia.","In July 1944 Anglo-American forces broke out of Normandy.","En julio de 1944 fuerzas angloamericanas avanzaron desde Normandía."],
["korea-context","signal","state-korea","A Guerra da Coreia tornou a península um ponto central da Guerra Fria para os Estados Unidos.","The Korean War made the peninsula a major Cold War battleground for US leaders.","La guerra de Corea convirtió la península en un punto central de la Guerra Fría para Estados Unidos."],
["vietnam-withdrawal","departure","state-vietnam","O governo Nixon iniciou a retirada de forças americanas enquanto negociava o fim da participação dos EUA.","The Nixon administration began withdrawing US forces while negotiating an end to US involvement.","El gobierno de Nixon inició la retirada de fuerzas estadounidenses mientras negociaba el fin de su participación."],
["kuwait-invasion","earth","un-iraq","O Iraque invadiu o Kuwait em 2 de agosto de 1990.","Iraq invaded Kuwait on 2 August 1990.","Irak invadió Kuwait el 2 de agosto de 1990."],
["un-response","record","un-iraq","O Conselho de Segurança condenou a invasão e exigiu a retirada iraquiana.","The Security Council condemned the invasion and demanded Iraqi withdrawal.","El Consejo de Seguridad condenó la invasión y exigió la retirada iraquí."],
["gulf-coalition","signal","un-iraq","Em janeiro de 1991, uma coalizão liderada pelos EUA iniciou ataques aéreos contra o Iraque.","In January 1991 a US-led coalition began air attacks on Iraq.","En enero de 1991 una coalición liderada por EE. UU. inició ataques aéreos contra Irak."],
["korea-armistice","record","un-korea","O armistício da Coreia foi assinado em 27 de julho de 1953 e estabeleceu uma zona desmilitarizada.","The Korean armistice was signed on 27 July 1953 and established a demilitarized zone.","El armisticio de Corea se firmó el 27 de julio de 1953 y estableció una zona desmilitarizada."]
]);
write("space-science",["Marte","Mars","planeta Marte"],[
source("nasa-mars","Mars Facts","NASA","https://science.nasa.gov/mars/facts/"),
source("nasa-solar","Solar System Facts","NASA","https://science.nasa.gov/solar-system/solar-system-facts/")
],[
["mars-year","earth","nasa-mars","Um ano em Marte dura cerca de 687 dias terrestres.","A Mars year lasts about 687 Earth days.","Un año en Marte dura unos 687 días terrestres."],
["mars-sol","signal","nasa-mars","O dia solar em Marte é chamado de sol.","A Martian solar day is called a sol.","El día solar en Marte se llama sol."],
["rocky-planets","earth","nasa-solar","Mercúrio, Vênus, Terra e Marte são planetas terrestres.","Mercury, Venus, Earth and Mars are terrestrial planets.","Mercurio, Venus, Tierra y Marte son planetas terrestres."]
]);
