"""Lê questões em duas colunas (Elite Concurso) usando fontes/posições.
Saída: lista de blocos {cap, secao, n, statement, alts{A..E}} em JSON."""
import sys, json, re, logging
logging.disable(logging.WARNING)
import pdfplumber
from pua import fix

def is_mont(w): return 'Montserrat' in w['fontname']

STOP_WORDS = ('Gabarito', 'GABARITO', 'FOLHA', 'Folha')

def page_events(page):
    W = page.width
    ws = page.extract_words(extra_attrs=['fontname', 'size'], keep_blank_chars=False, x_tolerance=1.5)
    ws = [w for w in ws if w['top'] < page.height - 45]  # rodapé
    # o gabarito pode começar no meio da página: corta tudo abaixo do título
    stops = [w['top'] for w in ws if is_mont(w) and w['size'] >= 10 and w['text'] in STOP_WORDS]
    if stops: ws = [w for w in ws if w['top'] < min(stops) - 2]
    cols = [[w for w in ws if w['x0'] < W / 2 - 4], [w for w in ws if w['x0'] >= W / 2 - 4]]
    out = []
    for col in cols:
        ev = []
        text = []
        for w in col:
            t = w['text'] = fix(w['text'])
            if is_mont(w) and re.fullmatch(r'\d{1,3}', t) and 8.0 <= w['size'] <= 9.5:
                ev.append((w['top'] - 4, 'Q', int(t), w['x0']))
            elif is_mont(w) and re.fullmatch(r'[A-E]', t) and 6.8 <= w['size'] <= 8.0:
                ev.append((w['top'] - 4, 'A', t, w['x0']))
            elif is_mont(w) and w['size'] >= 10:
                ev.append((w['top'], 'H', t, w['x0']))
            else:
                text.append(w)
        # agrupa texto em linhas
        text.sort(key=lambda w: (round(w['top']), w['x0']))
        lines = []
        for w in text:
            if lines and abs(lines[-1]['top'] - w['top']) < 2.5:
                lines[-1]['words'].append(w)
            else:
                lines.append({'top': w['top'], 'words': [w]})
        for l in lines:
            l['words'].sort(key=lambda w: w['x0'])
            parts = []
            for w in l['words']:
                b = 'Bold' in w['fontname'] or 'SemiBold' in w['fontname']
                if b and parts and parts[-1][0]: parts[-1][1].append(w['text'])
                else: parts.append((b, [w['text']]))
            txt = ' '.join(('**' + ' '.join(ws) + '**') if b else ' '.join(ws) for b, ws in parts)
            ev.append((l['top'], 'T', txt, l['words'][0]['x0']))
        # cabeçalhos (Montserrat grandes) na mesma linha viram um só
        ev.sort(key=lambda e: (e[0], e[3]))
        merged = []
        for e in ev:
            if e[1] == 'H' and merged and merged[-1][1] == 'H' and abs(merged[-1][0] - e[0]) < 3:
                merged[-1] = (merged[-1][0], 'H', merged[-1][2] + ' ' + e[2], merged[-1][3])
            else:
                merged.append(e)
        out.extend(merged)
    return out

def join(parts):
    s = ''
    for p in parts:
        p = p.strip()
        if not p: continue
        if s.endswith('‐') or s.endswith('-') and re.search(r'\w-$', s) and False:
            s = s[:-1] + p
        elif s.endswith('‐'):  # hífen de quebra (U+2010)
            s = s[:-1] + p
        else:
            s = (s + ' ' + p) if s else p
    return s

def tidy(s):
    s = re.sub(r'\*\* \*\*', ' ', s)
    s = re.sub(r'\*\*([.,;:!?)]+)', r'\1**', s)  # pontuação colada
    s = re.sub(r'\*\* ([.,;:!?])', r'**\1', s)
    return s

def parse(path, first, last):
    pdf = pdfplumber.open(path)
    qs = []
    cur = None
    alt = None
    secao = None
    for pi in range(first - 1, last):
        for top, kind, val, x in page_events(pdf.pages[pi]):
            if kind == 'H':
                secao = val
                continue
            if kind == 'Q':
                cur = {'page': pi + 1, 'secao': secao, 'n': val, 'st': [], 'alts': {}}
                qs.append(cur); alt = None
            elif kind == 'A' and cur is not None:
                alt = val; cur['alts'][alt] = []
            elif kind == 'T' and cur is not None:
                if alt: cur['alts'][alt].append(val)
                else: cur['st'].append(val)
    for q in qs:
        q['statement'] = tidy(join(q.pop('st')))
        q['alts'] = {k: tidy(join(v)) for k, v in q['alts'].items()}
    return qs

if __name__ == '__main__':
    path, a, b, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
    qs = parse(path, a, b)
    json.dump(qs, open(out, 'w'), ensure_ascii=False, indent=1)
    print(len(qs))
