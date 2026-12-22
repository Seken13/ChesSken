"""Corta e nivela o pacote do gravador: python3 -I tools/preparar-sons.py sons-chessken.zip (requer numpy)

Sem filtros que tirem brilho: só corta, junta batidas distantes e iguala o volume.
"""
import io, re, sys, wave, zipfile
from pathlib import Path
import numpy as np

OUT = Path(__file__).resolve().parent.parent / 'src/sounds'
z = zipfile.ZipFile(sys.argv[1])
R = 48000


def read(name):
    w = wave.open(io.BytesIO(z.read(name + '.wav')))
    assert (w.getframerate(), w.getsampwidth(), w.getnchannels()) == (R, 3, 1), name
    b = np.frombuffer(w.readframes(w.getnframes()), np.uint8).reshape(-1, 3).astype(np.int32)
    x = b[:, 0] | b[:, 1] << 8 | b[:, 2] << 16
    x = np.where(x >= 1 << 23, x - (1 << 24), x) / 8388608
    # tira só o ronco abaixo de 60 Hz
    S = np.fft.rfft(x, len(x) + R // 10)
    f = np.fft.rfftfreq(len(x) + R // 10, 1 / R)
    return np.fft.irfft(S * np.clip((f - 30) / 30, 0, 1))[:len(x)]


def hit(x, ms, length):
    """Trecho que começa 2 ms antes do ataque perto de `ms` e dura até `length` ms."""
    a = int(ms * R / 1000)
    win = np.abs(x[max(0, a - R // 100):a + R // 25])
    on = max(0, a - R // 100) + int(np.argmax(win > win.max() * .15)) - R // 500
    on = max(0, on)
    y = x[on:on + int(length * R / 1000)].copy()
    up, down = R // 1000, min(len(y) // 3, R // 12)
    y[:up] *= np.linspace(0, 1, up)
    y[-down:] *= np.cos(np.linspace(0, np.pi / 2, down)) ** 2
    return y


def level(y, target=.03):
    S = np.fft.rfft(y); S[np.fft.rfftfreq(len(y), 1 / R) < 200] = 0
    y = y * target / np.sqrt((np.fft.irfft(S, len(y)) ** 2).sum() / R)
    pk = np.abs(y).max()
    return y * .92 / pk if pk > .92 else y


def pair(x, a, b, gap, first):
    """Duas batidas gravadas longe uma da outra, reaproximadas para `gap` ms."""
    p, q = level(hit(x, a, gap + 60)) * first, level(hit(x, b, 260))
    y = np.zeros(int(gap * R / 1000) + len(q))
    y[:min(len(p), len(y))] += p[:len(y)]
    y[-len(q):] += q
    return y


sets = {
    'peao': [level(hit(read(f'peao-0{i}'), t, 230)) for i, t in [(1, 35), (2, 30), (3, 30), (4, 30), (5, 30), (6, 30), (8, 400)]],
    'peca': [level(hit(read(f'peca-0{i}'), 32, 260), .034) for i in range(1, 9)],
    # 5 e 6 já têm as duas batidas coladas; nas outras a pausa era longa demais para um lance na tela
    'captura': [level(hit(read(f'captura-0{i}'), 30, 330), .036) for i in (5, 6)]
             + [pair(read(f'captura-0{i}'), 30, t, 65, .5) for i, t in [(1, 430), (3, 430), (7, 410)]],
    'xeque': [level(hit(read(f'xeque-0{i}'), 32, 280), .038) for i in (1, 3, 4, 5, 6, 7)],
    'roque': [pair(read(f'roque-0{i}'), 32, t, 170, .8) for i, t in [(1, 805), (2, 570), (3, 630), (5, 635), (6, 655)]],
    'promocao': [level(hit(read(f'promocao-0{i}'), t, 300), .036) for i, t in [(1, 30), (2, 655), (3, 675), (4, 435), (5, 670)]],
    'fim': [level(hit(read(f'fim-0{i}'), t, 420), .036) for i, t in [(1, 530), (3, 365), (4, 265), (5, 30)]],
    'arrastar': [level(hit(read(f'arrastar-0{i}'), 30, 330), .010) for i in (1, 2, 3, 4)],
    'arrumar': [level(hit(read(f'arrumar-0{i}'), 30, 1500), .045) for i in (1, 2, 3)],
}
for old in OUT.glob('meu-*.wav'):
    old.unlink()
for name, takes in sets.items():
    for i, y in enumerate(takes, 1):
        env = np.abs(y); last = np.nonzero(env > env.max() * .004)[0][-1]  # corta a cauda já inaudível
        y = np.clip(y[:last + 1], -.95, .95)
        with wave.open(str(OUT / f'meu-{name}-{i}.wav'), 'wb') as w:
            w.setparams((1, 2, R, 0, 'NONE', ''))
            w.writeframes((y * 32767).round().astype('<i2').tobytes())
    print(name, len(takes), 'picos', [round(float(np.abs(y).max()), 2) for y in takes], 'ms', [round(len(y) / R * 1000) for y in takes])
