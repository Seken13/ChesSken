"""Gera src/data/freq.json: quanto cada lance do adversário aparece nas partidas de um nível.
Uso: python3 tools/frequencias.py <partidas.pgn> [games.csv]   (precisa de `pip install chess`)
Fonte: partidas públicas do Lichess (CC0), só entre jogadores abaixo de MAX pontos no Lichess."""
import sys, re, csv, json, os, collections
from multiprocessing import Pool
import chess
MAX = 1600
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../src/data/')

def key(b): return b.board_fen() + (' w' if b.turn else ' b')

def games():
    seen = set(); h = {}
    def ok(m, w, b):
        k = (' '.join(m[:40]), w, b)
        if len(m) < 6 or k in seen: return False
        seen.add(k); return True
    for l in open(sys.argv[1], errors='replace'):
        if l[0] == '[':
            a = re.match(r'\[(\w+) "(.*)"\]', l)
            if a: h[a[1]] = a[2]
        elif l.strip():
            try: w, b = int(h['WhiteElo']), int(h['BlackElo'])
            except (KeyError, ValueError): h = {}; continue
            h = {}
            if max(w, b) < MAX:
                m = [x for x in re.sub(r'\{[^}]*\}|\([^)]*\)|\d+\.+|[?!]', '', l).split() if x[0] not in '$*' and x not in ('1-0', '0-1', '1/2-1/2')]
                if ok(m, w, b): yield m[:26]
    for f in sys.argv[2:]:
        for r in csv.DictReader(open(f)):
            m = r['moves'].split(); w, b = int(r['white_rating']), int(r['black_rating'])
            if max(w, b) < MAX and ok(m, w, b): yield m[:26]

def lines():
    c = None
    for l in open(ROOT + 'courses.txt'):
        if l.startswith('##') or not l.strip(): continue
        if l.startswith('#'): c = [x.strip() for x in l[1:].split('|')]; continue
        yield c[1] == 'w', re.sub(r'\{[^}]*\}', '', l.split(':', 1)[1].split(' | ')[0]).split()  # depois de " | " é só extensão

def wanted():
    w = set()
    for _, mv in lines():
        b = chess.Board()
        for x in mv: w.add(key(b)); b.push_san(x.strip('?!@'))
    return w

def count(a):
    gs, want = a; T = {}
    for m in gs:
        b = chess.Board()
        for x in m:
            k = key(b)
            try: mv = b.parse_san(x)
            except ValueError: break
            if k in want: T.setdefault(k, collections.Counter())[b.san(mv)] += 1
            b.push(mv)
    return T

if __name__ == '__main__':
    g = list(games()); want = wanted(); T = {}
    with Pool() as p:
        for t in p.imap(count, [(g[i::16], want) for i in range(16)]):
            for k, c in t.items(): T.setdefault(k, collections.Counter()).update(c)
    out = {}
    for white, mv in lines():
        b = chess.Board(); reach = 1.; share = []; done = False
        for x in mv:
            s = x.strip('?!@')
            if b.turn != white:
                c = T.get(key(b), {}); n = sum(c.values()); f = c.get(s, 0) / n if n else 0
                share.append(round(f * 100) if n >= 20 else -1)       # -1: poucas partidas para afirmar
                if not done: reach *= max(f, .5 / n) if n >= 15 else .25  # sem dados: estimativa só para ordenar
                if x != s: done = True
            b.push_san(s)
        out[' '.join(x.strip('?!@') for x in mv)] = [round(reach * 100, 3)] + share
    json.dump(out, open(ROOT + 'freq.json', 'w'), separators=(',', ':'))
    print(len(g), 'partidas,', len(out), 'linhas')
