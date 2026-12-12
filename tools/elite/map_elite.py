import json, re, math, unicodedata, collections, sys
S = sys.argv[1]
L = json.load(open(f'{S}/apostilas/leaves.json'))
A = json.load(open(f'{S}/apostilas/apostila.json'))
QC = json.load(open(f'{S}/apostilas/qc.json'))
SIM = json.load(open(f'{S}/apostilas/sim.json'))
title = {l['id']: l['title'] for l in L}
discs = sorted({(l['ordem'], l['name']) for l in L})

# seção -> subtópicos (ids do banco de teste; gravamos os TÍTULOS)
MAP = {
 '1.1': [3, 4], '1.2': [5], '1.3': [6], '1.4': [7], '1.5': [8], '1.6': [1], '1.7': [1], '1.8': [2], '1.9': [9], '1.10': [9],
 '1.11': [10], '1.12': [11], '1.13': [13], '1.14': [15], '1.15': [16], '1.16': [17], '1.17': [14], '1.18': [18], '1.19': [12],
 '1.20': [19], '1.21': [20], '1.22': [21],
 '2.1': [22], '2.2': [23], '2.3': [23], '2.4': [24], '2.5': [26, 27], '2.6': [28], '2.7': [30], '2.8': [32], '2.9': [33],
 '2.10': [34], '2.11': [35], '2.12': [37, 38], '2.13': [39],
 '3.0': [48], '3.1': [40], '3.2': [41], '3.3': [42], '3.4': [42], '3.5': [43], '3.6': [43], '3.7': [43], '3.8': [43], '3.9': [44],
 '3.10': [45], '3.11': [45], '3.12': [46], '3.13': [47, 48],
 '4.1': [49], '4.2': [50], '4.3': [51], '4.4': [51], '4.5': [52], '4.6': [53], '4.7': [53], '4.8': [53], '4.9': [54],
 '4.10': [55, 56], '4.11': [57, 58, 59], '4.12': [60], '4.13': [61],
 '5.1': [62], '5.2': [63], '5.3': [77], '5.4': [64], '5.5': [65], '5.6': [65], '5.7': [65], '5.8': [66], '5.9': [67], '5.10': [68],
 '5.11': [69, 70], '5.12': [71], '5.13': [72], '5.14': [73], '5.15': [74], '5.16': [75], '5.17': [76], '5.18': [78], '5.19': [79], '5.20': [80],
 '6.0': [90], '6.1': [81], '6.2': [82], '6.3': [82], '6.4': [83], '6.5': [84], '6.6': [85], '6.7': [86], '6.8': [87], '6.9': [86],
 '6.10': [87], '6.11': [88, 89],
 '7.1': [91], '7.2': [92], '7.3': [93], '7.4': [98], '7.5': [94], '7.6': [95], '7.7': [96], '7.8': [97], '7.9': [97], '7.10': [98], '7.11': [99, 100],
 '8.1': [102], '8.2': [102], '8.3': [102], '8.4': [102], '8.5': [103], '8.6': [104], '8.7': [104], '8.8': [104], '8.9': [104],
 '8.10': [104], '8.11': [105], '8.12': [106], '8.13': [105], '8.14': [106],
 '9.1': [107], '9.2': [108], '9.3': [109], '9.4': [110], '9.5': [111], '9.6': [112], '9.7': [113], '9.8': [114], '9.9': [114],
 '9.10': [115], '9.11': [116], '9.12': [117], '9.13': [118], '9.14': [119],
}
for (o, name), ch in zip(discs, A):
    ch['disciplina'] = name
    k = int(ch['cap'])
    for s in ch['secoes']:
        if not s['num']: s['num'] = f'{k}.0'; s['titulo'] = 'Introdução'
        s['topicos'] = [title[i] for i in MAP[s['num']]]

def norm(s): return unicodedata.normalize('NFD', s.lower()).encode('ascii', 'ignore').decode()
STOP = set('de da do das dos e a o as os em no na nos nas para por com sem ao aos um uma que se sua seu como mais ou foi ser sao esta este essa esse pelo pela entre sobre quando cliente banco'.split())
def toks(s): return [w for w in re.findall(r'[a-z0-9]+', norm(s)) if w not in STOP and len(w) > 2]

def vecs(chapter):
    docs = [toks(s['titulo']) * 4 + toks(s['md']) for s in chapter['secoes']]
    df = collections.Counter(w for d in docs for w in set(d))
    N = len(docs)
    idf = {w: math.log((N + 1) / (c + 0.5)) for w, c in df.items()}
    def vec(t):
        c = collections.Counter(t)
        v = {w: (1 + math.log(n)) * idf.get(w, 0) for w, n in c.items()}
        z = math.sqrt(sum(x * x for x in v.values())) or 1
        return {w: x / z for w, x in v.items()}
    return [vec(d) for d in docs], vec

def cos(a, b): return sum(x * b.get(w, 0) for w, x in a.items())
def qtext(q): return q['statement'] + ' ' + ' '.join(q['alts'].values()) + ' ' + q['comentario']

for (o, name), ch in zip(discs, A):
    sv, vec = vecs(ch)
    qs = [q for q in QC if int(q['cap']) == int(ch['cap'])]
    ordered = [q for q in qs if not (q['secao'] or '').startswith('Revisão geral')]
    rev = [q for q in qs if (q['secao'] or '').startswith('Revisão geral')]
    M = len(sv)
    sims = [[cos(vec(toks(qtext(q))), s) for s in sv] for q in ordered]
    # DP monotônico (seção não diminui ao longo das questões)
    NEG = -1e9
    best = [[NEG] * M for _ in ordered]; back = [[0] * M for _ in ordered]
    for j in range(M): best[0][j] = sims[0][j] - 0.02 * j
    for i in range(1, len(ordered)):
        run = NEG; arg = 0
        for j in range(M):
            if best[i - 1][j] > run: run, arg = best[i - 1][j], j
            best[i][j] = run + sims[i][j]; back[i][j] = arg
    j = max(range(M), key=lambda j: best[-1][j])
    path = [0] * len(ordered)
    for i in range(len(ordered) - 1, -1, -1):
        path[i] = j; j = back[i][j]
    for q, j in zip(ordered, path): q['secao_num'] = ch['secoes'][j]['num']
    for q in rev:
        s = [cos(vec(toks(qtext(q))), x) for x in sv]
        q['secao_num'] = ch['secoes'][max(range(M), key=lambda j: s[j])]['num']
    ch['_vec'] = (sv, vec)

# simulados: disciplina pela faixa de questões
FAIXAS = [(1, 10, 0), (11, 20, 1), (21, 25, 2), (26, 30, 3), (31, 45, 4), (46, 50, 5), (51, 55, 6), (56, 60, 7), (61, 70, 8)]
for q in SIM:
    k = next(c for a, b, c in FAIXAS if a <= q['n'] <= b)
    ch = A[k]; sv, vec = ch['_vec']
    s = [cos(vec(toks(qtext(q))), x) for x in sv]
    q['cap'] = q['cap']; q['disc_idx'] = k
    q['secao_num'] = ch['secoes'][max(range(len(sv)), key=lambda j: s[j])]['num']

for ch in A: ch.pop('_vec', None)
json.dump(A, open(f'{S}/apostilas/apostila_map.json', 'w'), ensure_ascii=False)
json.dump(QC, open(f'{S}/apostilas/qc_map.json', 'w'), ensure_ascii=False)
json.dump(SIM, open(f'{S}/apostilas/sim_map.json', 'w'), ensure_ascii=False)
# relatório: transições na ordem
for ch in A[:2]:
    qs = [q for q in QC if int(q['cap']) == int(ch['cap']) and not (q['secao'] or '').startswith('Revisão')]
    prev = None
    for q in qs:
        if q['secao_num'] != prev:
            print(ch['cap'], 'Q', q['n'], '→', q['secao_num'], '|', q['statement'][:70]); prev = q['secao_num']
