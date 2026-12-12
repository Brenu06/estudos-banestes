"""Converte a apostila (Elite Concurso) em Markdown, por capítulo e seção."""
import sys, re, json, logging
logging.disable(logging.WARNING)
sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0])
import pdfplumber
from pua import fix

def inside(w, b, pad=1.5):
    return w['x0'] >= b[0] - pad and w['x1'] <= b[2] + pad and w['top'] >= b[1] - pad and w['bottom'] <= b[3] + pad

def bold(w): return 'Bold' in w['fontname']
def mont(w): return 'Montserrat' in w['fontname']

def joinl(parts):
    s = ''
    for p in parts:
        p = p.strip()
        if not p: continue
        if s.endswith('‐**') and p.startswith('**'): s = s[:-3] + p[2:]
        elif s.endswith('‐'): s = s[:-1] + p
        else: s = (s + ' ' + p) if s else p
    s = re.sub(r'\*\* \*\*', ' ', s)
    s = re.sub(r'\*\* ([.,;:!?)])', r'**\1', s)
    s = re.sub(r'\( \*\*', '(**', s)
    return s

def lines_of(words):
    words = sorted(words, key=lambda w: (round(w['top']), w['x0']))
    lines = []
    for w in words:
        if lines and abs(lines[-1]['top'] - w['top']) < 3 and w['x0'] >= lines[-1]['words'][-1]['x0'] - 1:
            lines[-1]['words'].append(w)
        else:
            lines.append({'top': w['top'], 'words': [w]})
    for l in lines:
        ws = sorted(l['words'], key=lambda w: w['x0'])
        l['words'] = ws
        parts = []
        for w in ws:
            b = bold(w)
            if b and parts and parts[-1][0]: parts[-1][1].append(w['text'])
            else: parts.append((b, [w['text']]))
        l['text'] = ' '.join(('**' + ' '.join(t) + '**') if b else ' '.join(t) for b, t in parts)
        l['size'] = max(w['size'] for w in ws)
        l['mont'] = all(mont(w) for w in ws)
        l['x0'] = ws[0]['x0']
        l['bottom'] = max(w['bottom'] for w in ws)
    return lines

def para_md(lines):
    """Linhas de texto corrido -> parágrafos/listas."""
    out, buf, last = [], [], None
    def flush():
        if buf: out.append(joinl(buf)); buf.clear()
    for l in lines:
        t = l['text'].strip()
        if not t: continue
        if t.startswith('▸'):
            flush(); out.append('### ' + t.lstrip('▸ ').strip()); last = l; continue
        gap = (l['top'] - last['bottom']) if last else 0
        if t.startswith('•') or t.startswith('✔') or t.startswith('✘') or re.match(r'^\d+\.\s', t):
            flush(); t = re.sub(r'^[•]\s*', '- ', t); buf.append(t)
        elif last is not None and gap > 9:
            flush(); buf.append(t)
        else:
            buf.append(t)
        last = l
    flush()
    return '\n\n'.join(out)

def cell(c):
    if c is None: return ''
    c = fix(c).replace('\n', ' ‖ ')
    c = re.sub(r'‐ ‖ ', '', c).replace(' ‖ ', ' ')
    return c.replace('|', '/').strip()

def table_md(t):
    rows = [[cell(c) for c in r] for r in t.extract()]
    rows = [r for r in rows if any(r)]
    if not rows: return ''
    n = max(len(r) for r in rows)
    rows = [r + [''] * (n - len(r)) for r in rows]
    if n == 1:
        return '\n'.join('- ' + r[0] for r in rows)
    md = ['| ' + ' | '.join(rows[0]) + ' |', '|' + '---|' * n]
    md += ['| ' + ' | '.join(r) + ' |' for r in rows[1:]]
    return '\n'.join(md)

NAVY = (0.0431, 0.1216, 0.2275)

def near(c, ref, tol=0.03):
    return isinstance(c, (tuple, list)) and len(c) == 3 and all(abs(a - b) < tol for a, b in zip(c, ref))

def build_tables(page, words):
    heads = [r for r in page.rects if near(r.get('non_stroking_color'), NAVY) and 14 < r['height'] < 60 and r['width'] > 30]
    rows = {}
    for r in heads: rows.setdefault(round(r['top']), []).append(r)
    thin = [r for r in page.rects if r['height'] <= 1.6 and r['width'] > 25]
    tables = []
    for top, cells in sorted(rows.items()):
        cells = sorted(cells, key=lambda r: r['x0'])
        cols = []
        for c in cells:
            if cols and abs(cols[-1][0] - c['x0']) < 2: continue
            cols.append((c['x0'], c['x1']))
        X0, X1 = cols[0][0], cols[-1][1]
        hb = max(c['bottom'] for c in cells)
        # barreira: próximo cabeçalho de tabela ou texto/título fora do padrão da tabela
        barreiras = [t for t in rows if t > top + 3] + [w['top'] for w in words if w['top'] > hb and w['size'] > 9.6 and w['x1'] > X0 and w['x0'] < X1]
        barreira = min(barreiras) - 1 if barreiras else 1e9
        seps = sorted({round(r['top'], 1) for r in thin if hb - 2 < r['top'] < barreira and r['x0'] >= X0 - 2 and r['x1'] <= X1 + 2})
        # separadores contíguos (no máximo 90 pt entre um e outro)
        bounds = [hb]
        for y in seps:
            if y - bounds[-1] > 90: break
            if y - bounds[-1] > 4: bounds.append(y)
        # última linha: vai até a próxima palavra que não é da tabela
        last = bounds[-1]
        below = [w for w in words if w['top'] > last + 1 and w['x0'] >= X0 - 2 and w['x1'] <= X1 + 2]
        stop = min(last + 80, barreira)
        for w in sorted(below, key=lambda w: w['top']):
            if w['size'] > 9.6 or w['top'] - last > 80:
                stop = min(stop, w['top'] - 1); break
        rowsY = list(zip([top] + bounds, bounds + [stop]))
        grid = []
        for (y0, y1) in rowsY:
            row = []
            for (cx0, cx1) in cols:
                ws = [w for w in words if y0 - 1 <= (w['top'] + w['bottom']) / 2 <= y1 + 1 and cx0 - 1 <= (w['x0'] + w['x1']) / 2 <= cx1 + 1]
                row.append(joinl([l['text'] for l in lines_of(ws)]).replace('|', '/') if ws else '')
            if any(row): grid.append(row)
        if not grid: continue
        n = len(cols)
        md = ['| ' + ' | '.join(grid[0]) + ' |', '|' + '---|' * n] + ['| ' + ' | '.join(r) + ' |' for r in grid[1:]]
        if n == 1: md = ['**' + grid[0][0].strip('*') + '**', ''] + ['- ' + r[0] for r in grid[1:]]
        tables.append(((X0, top, X1, stop), '\n'.join(md)))
    return tables

def page_blocks(page):
    H = page.height
    words = [dict(w, text=fix(w['text'])) for w in page.extract_words(extra_attrs=['fontname', 'size'], x_tolerance=1.5)]
    words = [w for w in words if w['top'] < H - 40 and '§' not in w['text']]
    tables = build_tables(page, words)
    tb = [t[0] for t in tables]
    rects = {}
    for r in page.rects:
        if r['width'] > 90 and r['height'] > 28 and r['width'] < page.width - 60:
            b = (round(r['x0']), round(r['top']), round(r['x1']), round(r['bottom']))
            if not any(b[0] >= t[0] - 3 and b[2] <= t[2] + 3 and b[1] >= t[1] - 3 and b[3] <= t[3] + 3 for t in tb):
                rects[b] = True
    # só caixas "folha" (que não contêm outra caixa)
    boxes = [b for b in rects if not any(o != b and o[0] >= b[0] - 1 and o[2] <= b[2] + 1 and o[1] >= b[1] - 1 and o[3] <= b[3] + 1 for o in rects)]
    blocks = []
    used = set()
    for b, md in tables:
        blocks.append((b[1], b[0], 'table', md))
        for i, w in enumerate(words):
            if inside(w, b, 3): used.add(i)
    for b in boxes:
        ws = [w for i, w in enumerate(words) if i not in used and inside(w, b)]
        if not ws: continue
        for i, w in enumerate(words):
            if inside(w, b): used.add(i)
        ls = lines_of(ws)
        title = ''
        if ls and ls[0]['mont']:
            title = ls[0]['text'].strip(); ls = ls[1:]
        body = para_md(ls)
        md = ''
        if title: md += f'**{title.strip("*")}**\n\n'
        md += body
        md = '\n'.join('> ' + x if x else '>' for x in md.split('\n'))
        blocks.append((b[1], b[0], 'box', md))
    rest = [w for i, w in enumerate(words) if i not in used]
    ls = lines_of(rest)
    # agrupa linhas consecutivas de texto corrido; títulos separados
    i = 0
    flow = []
    while i < len(ls):
        l = ls[i]
        if l['mont'] and l['size'] >= 14:
            num = ''
            title = [l['text'].strip()]
            k = i + 1
            while k < len(ls) and (ls[k].get('skip') or (re.fullmatch(r'\d+\.\d+', ls[k]['text'].strip()) and ls[k]['mont'])) and ls[k]['top'] - l['top'] < 40:
                k += 1
            while k < len(ls) and ls[k]['mont'] and ls[k]['size'] >= 14 and ls[k]['top'] - l['top'] < 40:
                title.append(ls[k]['text'].strip()); ls[k]['skip'] = True; k += 1
            # número da seção (Montserrat 11) na mesma faixa
            for o in ls:
                if o is not l and o['mont'] and abs(o['top'] - l['top']) < 22 and re.fullmatch(r'\d+\.\d+', o['text'].strip()):
                    num = o['text'].strip(); o['skip'] = True
            blocks.append((l['top'], l['x0'], 'h2', (num, ' '.join(title))))
            i += 1; continue
        if l.get('skip'): i += 1; continue
        if re.fullmatch(r'\d+\.\d+', l['text'].strip()) and l['mont']:
            nxt = [o for o in ls if o is not l and o['mont'] and o['size'] >= 14 and abs(o['top'] - l['top']) < 22]
            if nxt: i += 1; continue
        if l['mont'] and 11 <= l['size'] < 14:
            blocks.append((l['top'], l['x0'], 'h3', l['text'].strip().lstrip('▸').strip()))
            i += 1; continue
        if l['size'] < 8:  # rodapé
            i += 1; continue
        j = i
        grp = []
        obst = tb + boxes
        while j < len(ls) and not (ls[j]['mont'] and ls[j]['size'] >= 11) and ls[j]['size'] >= 8:
            if ls[j].get('skip'): j += 1; continue
            if grp and any(grp[-1]['top'] < o[1] < ls[j]['top'] for o in obst): break
            grp.append(ls[j]); j += 1
        if not grp:
            i = max(j, i + 1); continue
        blocks.append((grp[0]['top'], grp[0]['x0'], 'p', grp))
        i = j
    blocks.sort(key=lambda b: (round(b[0] / 4), b[1]))
    return blocks

def render(blocks):
    out = []
    for top, x, kind, val in blocks:
        if kind == 'h2':
            out.append(('h2', val))
        elif kind == 'h3':
            out.append(('md', f'### {val}'))
        elif kind == 'p':
            # linhas Montserrat pequenas soltas viram negrito
            for l in val:
                if l['mont']: l['text'] = f"**{l['text'].strip('*')}**"
            out.append(('md', para_md(val)))
        else:
            out.append(('md', val))
    return out

if __name__ == '__main__':
    path, out = sys.argv[1], sys.argv[2]
    pdf = pdfplumber.open(path)
    chapters = []
    cur_ch = None
    cur_sec = None
    for pi, page in enumerate(pdf.pages):
        txt = page.extract_text() or ''
        m = re.search(r'§CAP(\w+)§', txt)
        if m:
            cur_ch = {'cap': m.group(1), 'secoes': []}
            chapters.append(cur_ch); cur_sec = None
        if not cur_ch: continue
        # página de abertura de capítulo (sem marcador) = capa do próximo capítulo: ignora
        if re.search(r'PARTE \d', txt.replace(' ', '')) or re.search(r'PARTE\s*\d\s*·', txt):
            continue
        for kind, val in render(page_blocks(page)):
            if kind == 'h2':
                num, tit = val
                m2 = re.match(r'^(\d+\.\d+)\s+(.*)$', tit)
                if m2: num, tit = m2.group(1), m2.group(2)
                if cur_sec is not None and not cur_sec['md'] and (num == cur_sec['num'] or not num):
                    cur_sec['titulo'] += ' ' + tit  # título em duas linhas
                    continue
                cur_sec = {'num': num, 'titulo': tit, 'md': [], 'page': pi + 1}
                cur_ch['secoes'].append(cur_sec)
            else:
                if cur_sec is None:
                    cur_sec = {'num': '', 'titulo': '(introdução)', 'md': [], 'page': pi + 1}
                    cur_ch['secoes'].append(cur_sec)
                if val.strip(): cur_sec['md'].append(val)
    for ch in chapters:
        for s in ch['secoes']:
            s['md'] = '\n\n'.join(s['md'])
    json.dump(chapters, open(out, 'w'), ensure_ascii=False, indent=1)
    for ch in chapters:
        print(ch['cap'], len(ch['secoes']), [s['num'] + ' ' + s['titulo'][:30] for s in ch['secoes']][:40])
