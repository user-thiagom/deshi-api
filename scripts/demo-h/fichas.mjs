// Cenários fictícios da apresentação. As metas não são recomendações para pessoas reais.
const strength = (nome, series, repeticoes, descansoSegundos, cargaKg) => [nome, {
    series, repeticoes, descansoSegundos, ...(cargaKg === undefined ? {} : { cargaKg })
}]
const rounds = (nome, rounds, duracaoRoundSegundos, descansoSegundos, quantidade) => [nome, {
    rounds, duracaoRoundSegundos, ...(descansoSegundos === undefined ? {} : { descansoSegundos }),
    ...(quantidade === undefined ? {} : { quantidade })
}]
const swim = (nome, distanciaMetros, extras = {}) => [nome, { distanciaMetros, ...extras }]
const count = (nome, quantidade, extras = {}) => [nome, { quantidade, ...extras }]
const yoga = (nome, duracaoSegundos, quantidade) => [nome, {
    duracaoSegundos, ...(quantidade === undefined ? {} : { quantidade })
}]

const squat = 'Agachamento livre', bench = 'Supino reto', row = 'Remada Curvada com Barra'
const dbBench = 'Supino Alternado com Halteres', incline = 'Supino Inclinado com Halteres'
const fly = 'Crucifixo com halteres', shoulder = 'Desenvolvimento de Ombro no Banco com Halteres'
const side = 'Elevação lateral de braços com halteres', triceps = 'Tríceps Pulley barra V'
const seated = 'Remada Sentada com Cabo', rear = 'Elevação lateral de deltóide posterior com halteres'
const pull = 'Puxada Alta', curl = 'Rosca Direta com Barra', hammer = 'Rosca martelo'
const press = 'Leg Press', extend = 'Cadeira extensora', legCurl = 'Mesa flexora'
const romanian = 'Levantamento Terra Romeno', deadlift = 'Levantamento Terra'
const calf = 'Elevação de Panturrilha na Máquina', lunge = 'Afundo com Halteres', core = 'Contração abdominal'
const air = 'Agachamento com peso corporal', burpee = 'Burpee', box = 'Salto na caixa'
const swing = 'Swing com kettlebell', step = 'Passada alternada (CrossFit)', circuit = 'Circuito de burpees e agachamentos'
const shadow = 'Sombra de boxe', bag = 'Saco: jab e direto', footwork = 'Deslocamento em guarda'
const jab = 'Jab', cross = 'Direto', combo = 'Combinação jab-direto', dodge = 'Esquiva lateral'
const kick = 'Chute circular', knee = 'Joelhada frontal', teep = 'Teep', check = 'Defesa de chute (check)'
const elbow = 'Cotovelada horizontal', thaiCombo = 'Combinação de teep e chute circular'
const crawl = 'Nado crawl', back = 'Nado costas', breast = 'Nado peito', endurance = 'Crawl de resistência'
const kickboard = 'Educativo de crawl com prancha', breath = 'Crawl com respiração bilateral', sprint = 'Tiro de crawl'
const serve = 'Saque', target = 'Saque em alvos', forehand = 'Forehand'
const backhand = 'Backhand', volley = 'Voleio', lateral = 'Deslocamento lateral no tênis'
const sun = 'Saudação ao sol', cat = 'Gato-vaca', runner = 'Postura do corredor'
const tree = 'Postura da árvore', chair = 'Postura da cadeira', child = 'Postura da criança'

export const fichas = {
    lucas: [
        [strength(bench,4,8,120,47.5), strength(incline,3,10,90,16), strength(fly,3,12,60,10), strength(shoulder,3,10,90,14), strength(side,3,15,45,6), strength(triceps,3,12,60,20)],
        [strength(squat,4,8,120,52.5), strength(press,3,10,105,110), strength(romanian,3,10,90,42.5), strength(extend,3,12,60,30), strength(legCurl,3,12,60,25), strength(calf,4,15,45,35)],
        [strength(row,4,8,120,42.5), strength(pull,3,12,75,25), strength(seated,3,10,90,35), strength(rear,3,15,45,5), strength(curl,3,10,60,17.5), strength(hammer,2,12,45,8)]
    ],
    mariana: [
        [strength(squat,3,10,90,22.5), strength(dbBench,3,10,75,8), strength(seated,3,12,75,22.5), strength(romanian,3,10,90,25), strength(shoulder,2,12,60,6), strength(core,2,15,45)],
        [strength(press,3,12,90,65), strength(pull,3,12,75,18), strength('Supino com Halteres',3,10,75,8), strength(lunge,2,10,60,5), strength(legCurl,3,12,60,18), strength(core,2,12,45)],
        [strength(air,2,12,30), strength(step,2,10,45), strength(swing,3,12,60,8), strength(burpee,2,6,60), rounds(circuit,2,60,75,12)]
    ],
    pedro: [
        [strength(deadlift,4,4,180,95), strength(press,3,6,150,155), strength(romanian,3,6,120,60), strength(legCurl,3,8,75,35), strength(core,3,10,45)],
        [strength(bench,4,4,180,70), strength(row,4,6,135,57.5), strength(shoulder,3,8,105,18), strength(seated,3,10,75,42.5), strength(triceps,3,10,60,25)],
        [strength(lunge,3,8,90,12), strength(romanian,3,8,105,55), strength(legCurl,3,10,75,32), strength(calf,3,12,60,45), strength(core,3,12,45)]
    ],
    beatriz: [
        [strength(air,2,12,30), strength(box,3,6,75), strength(swing,3,10,60,12), rounds(circuit,5,90,60,16), strength(step,2,10,45)],
        [strength(step,2,8,40), strength(swing,3,12,60,12), strength(burpee,3,8,60), strength(box,3,5,75), rounds(circuit,3,75,60,14)],
        [strength(air,2,15,35), strength(step,3,10,55,6), strength(box,3,6,75), strength(swing,3,10,65,14), strength(burpee,2,8,55)]
    ],
    gabriel: [
        [rounds(shadow,2,90,60), rounds(footwork,2,60,45), rounds(bag,4,120,90), rounds(combo,3,90,75), rounds(dodge,2,60,45)],
        [rounds(footwork,2,60,45), rounds(jab,3,75,45), rounds(cross,3,75,60), rounds(dodge,2,75,45), rounds(combo,3,100,75), rounds(shadow,2,90,45)],
        [rounds(teep,3,75,45), rounds(kick,3,90,60), rounds(knee,3,75,60), rounds(check,2,60,45), rounds(thaiCombo,3,90,75), rounds(elbow,2,60,50)]
    ],
    camila: [
        [swim(crawl,200), swim(kickboard,100,{ duracaoSegundos:240 }), swim(endurance,1000,{ duracaoSegundos:1500 }), swim(breast,200,{ duracaoSegundos:420 }), swim(back,100)],
        [swim(crawl,150), swim(kickboard,100,{ duracaoSegundos:240 }), swim(breath,200,{ duracaoSegundos:420 }), swim(sprint,50,{ series:4, duracaoSegundos:50, descansoSegundos:35 }), swim(back,100)]
    ],
    bruno: [
        [count(lateral,24,{ duracaoSegundos:240 }), count(serve,48), count(target,24,{ duracaoSegundos:360 }), count(forehand,24,{ duracaoSegundos:240 })],
        [count(lateral,30,{ duracaoSegundos:240 }), count(forehand,36,{ duracaoSegundos:360 }), count(backhand,30,{ duracaoSegundos:360 }), count(volley,24,{ duracaoSegundos:300 }), count(target,16,{ duracaoSegundos:240 })]
    ],
    juliana: [
        [yoga(cat,150,8), yoga(runner,180), yoga(sun,660,6), yoga(chair,90), yoga(tree,120), yoga(child,240)],
        [yoga(cat,120,6), yoga(sun,420,4), yoga(chair,150), yoga(tree,240), yoga(runner,120), yoga(child,180)],
        [yoga(sun,540,5), yoga(chair,120), yoga(tree,150), yoga(runner,180), yoga(cat,180,8), yoga(child,240)]
    ]
}

export const modelos = {
    rafael: [
        ['Full body A', 'Combina agachamento, empurrar e puxar com acessórios para posteriores e tronco.', fichas.mariana[0]],
        ['Full body B', 'Usa leg press e puxada, com trabalho unilateral, supino e tronco.', fichas.mariana[1]],
        ['Superiores', 'Dá ênfase a peito, ombros e tríceps com progressão do composto para os acessórios.', fichas.lucas[0]],
        ['Inferiores', 'Equilibra agachamento, padrão de quadril e acessórios para quadríceps, posteriores e panturrilha.', fichas.lucas[1]],
        ['Hipertrofia · Costas e bíceps', 'Ficha única de puxadas, deltoides posteriores e bíceps para integrar uma divisão.', fichas.lucas[2]],
        ['Treino de força', 'Prioriza levantamento terra e leg press, com descanso maior nos movimentos principais.', fichas.pedro[0]],
        ['Circuito funcional', 'Começa com movimentos sem carga e alterna técnica de quadril, saltos e rounds.', fichas.beatriz[0]]
    ],
    andre: [
        ['Boxe técnico', 'Pratica jab, direto e esquiva antes de ligar a sequência à sombra.', fichas.gabriel[1]],
        ['Boxe de resistência', 'Alterna sombra, deslocamento, saco e defesa com rounds progressivos.', fichas.gabriel[0]],
        ['Muay Thai fundamentos', 'Organiza teep, chutes, joelhadas e defesa antes do bloco de combinações.', fichas.gabriel[2].slice(0,5)],
        ['Muay Thai combinações', 'Encadeia teep e chute circular depois de praticar os dois movimentos isoladamente.', [rounds(teep,2,75,45), rounds(kick,2,90,60), rounds(thaiCombo,4,90,75), rounds(knee,2,75,60)]],
        ['Natação técnica', 'Trabalha pernada com prancha, respiração bilateral e tiros curtos com recuperação.', fichas.camila[1]],
        ['Natação resistência', 'Parte de um aquecimento simples e reserva o maior bloco para crawl contínuo.', fichas.camila[0]],
        ['Tênis fundamentos', 'Usa deslocamento para preparar forehand, backhand e voleio, com precisão ao final.', fichas.bruno[1]],
        ['Tênis saque', 'Alterna saques livres e à mira de alvos após preparar a movimentação.', fichas.bruno[0]],
        ['Yoga mobilidade', 'Combina mobilidade de coluna e quadril, uma sequência dinâmica e repouso final.', fichas.juliana[0]],
        ['Yoga equilíbrio', 'Prepara o equilíbrio em pé e dá mais tempo às sustentações de cadeira e árvore.', fichas.juliana[1]]
    ]
}

export const nomesPerfis = {
    Musculação: 'Hipertrofia — padrão', CrossFit: 'Circuito funcional', Boxe: 'Boxe — resistência',
    'Muay Thai': 'Muay Thai — técnica em rounds', Natação: 'Natação — técnica',
    Tênis: 'Tênis — fundamentos', Yoga: 'Yoga — mobilidade'
}

// A mesma curadoria alimenta modelos oficiais e particulares. Carga fica aberta nos modelos.
export const oficiais = {
    'corpo-inteiro': fichas.mariana[0], 'membros-superiores': fichas.lucas[0].slice(0,4).concat(fichas.lucas[2].slice(0,2)),
    'membros-inferiores': fichas.lucas[1], empurrar: fichas.lucas[0], puxar: fichas.lucas[2],
    pernas: fichas.lucas[1].filter(([name]) => name !== squat).concat([[lunge, {}]]),
    'crossfit-iniciantes': fichas.mariana[2], 'crossfit-resistencia': fichas.beatriz[0], 'crossfit-forca': fichas.beatriz[2],
    'boxe-tecnica': fichas.gabriel[1],
    'boxe-deslocamento': [rounds(footwork,3,60,45), rounds(dodge,2,75,45), rounds(combo,3,90,60), rounds(shadow,2,90,45)],
    'boxe-resistencia': fichas.gabriel[0], 'muay-fundamentos': modelos.andre[2][2], 'muay-combinacoes': modelos.andre[3][2],
    'muay-resistencia': [rounds(teep,2,60,45), rounds(check,2,75,60), rounds(kick,4,100,75), rounds(knee,3,90,75), rounds(thaiCombo,3,120,90)],
    'natacao-tecnica': fichas.camila[1].filter(([name]) => name !== sprint),
    'natacao-resistencia': fichas.camila[0],
    'natacao-intervalado': [swim(crawl,250), swim(kickboard,100), swim(sprint,50,{ series:5, descansoSegundos:40 }), swim(back,150)],
    'tenis-fundamentos': fichas.bruno[1], 'tenis-saque': fichas.bruno[0],
    'tenis-deslocamento': [count(lateral,36,{ duracaoSegundos:300 }), count(backhand,24,{ duracaoSegundos:300 }), count(forehand,32,{ duracaoSegundos:300 }), count(volley,24,{ duracaoSegundos:240 })],
    'yoga-mobilidade': fichas.juliana[0], 'yoga-equilibrio': fichas.juliana[1],
    'yoga-iniciantes': [yoga(cat,120,6), yoga(runner,90), yoga(sun,360,3), yoga(chair,75), yoga(tree,120), yoga(child,180)]
}
