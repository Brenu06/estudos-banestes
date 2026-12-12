"""Extrai questões + gabarito comentado de um livro Elite Concurso (bônus 2 ou 3)."""
import sys, json, re, subprocess, logging
logging.disable(logging.WARNING)
sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0])
from parse_elite_q import parse
from pua import fix

def page_text(path, p):
    return fix(subprocess.run(['pdftotext', '-layout', '-f', str(p), '-l', str(p), path, '-'], capture_output=True, text=True).stdout)

def npages(path):
    out = subprocess.run(['pdfinfo', path], capture_output=True, text=True).stdout
    return int(re.search(r'Pages:\s+(\d+)', out).group(1))

def parse_gabarito(path, first, last):
    """Comentários: 'NN   L   texto' + linhas de continuação."""
    com = {}
    cur = None
    for p in range(first, last + 1):
        for line in page_text(path, p).split('\n'):
            if 'ELITE CONCURSO' in line or line.strip().startswith('Gabarito comentado'):
                continue
            m = re.match(r'^\s{0,6}(\d{2,3})\s+([A-E])\s{2,}(\S.*)$', line)
            if m:
                cur = int(m.group(1))
                com[cur] = {'g': m.group(2), 'c': [m.group(3).strip()]}
                continue
            if re.match(r'^\s*(\d{1,3}\s+[A-E]\s+){2,}', line):  # grade de respostas
                cur = None
                continue
            if cur is not None and re.match(r'^\s{8,}\S', line):
                com[cur]['c'].append(line.strip())
            elif line.strip() == '':
                pass
            else:
                cur = None
    out = {}
    for n, v in com.items():
        txt = ''
        for part in v['c']:
            txt = txt[:-1] + part if txt.endswith('‐') else (txt + ' ' + part if txt else part)
        out[n] = {'gabarito': v['g'], 'comentario': txt}
    return out

def grade(path, first, last):
    g = {}
    for p in range(first, last + 1):
        for m in re.finditer(r'(?<!\S)(\d{1,3})\s+([A-E])(?=\s{2,}|\s*$)', page_text(path, p), re.M):
            g.setdefault(int(m.group(1)), m.group(2))
    return g

if __name__ == '__main__':
    path, out = sys.argv[1], sys.argv[2]
    N = npages(path)
    marks = []
    for p in range(1, N + 1):
        t = page_text(path, p)
        for m in re.finditer(r'§CAP(\w+)§', t): marks.append((p, 'cap', m.group(1)))
        for m in re.finditer(r'^\s*Gabarito comentado\s*·\s*(.+)$', t, re.M): marks.append((p, 'gab', m.group(1).strip()))
        if re.search(r'^\s*GABARITO COMENTADO', t, re.M) or re.search(r'^\s*Gabarito comentado\s*$', t, re.M): marks.append((p, 'gab', ''))
        if re.search(r'^\s*FOLHA DE RESPOSTAS', t, re.M | re.I): marks.append((p, 'folha', ''))
    print(marks, file=sys.stderr)
    caps = [m for m in marks if m[1] == 'cap']
    result = []
    for i, (p, _, cap) in enumerate(caps):
        end = caps[i + 1][0] - 1 if i + 1 < len(caps) else N
        gabs = [m for m in marks if m[1] == 'gab' and p <= m[0] <= end]
        folhas = [m for m in marks if m[1] == 'folha' and p <= m[0] <= end]
        gp = gabs[0][0]
        qend = folhas[0][0] if folhas else gp
        qs = [q for q in parse(path, p, qend) if len(q['alts']) == 5]
        com = parse_gabarito(path, gp, end)
        gr = grade(path, gp, end)
        for q in qs:
            c = com.get(q['n'])
            q['gabarito'] = c['gabarito'] if c else gr.get(q['n'])
            q['grade'] = gr.get(q['n'])
            q['comentario'] = c['comentario'] if c else ''
            q['cap'] = cap
        result.extend(qs)
        print(cap, 'páginas', p, qend, 'gab', gp, end, 'questões', len(qs), 'comentários', len(com), file=sys.stderr)
    json.dump(result, open(out, 'w'), ensure_ascii=False, indent=1)
