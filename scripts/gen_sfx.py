"""Generates the short sound effects in public/sfx (pure python, no deps)."""
import math, os, random, struct, wave

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "sfx")
os.makedirs(OUT, exist_ok=True)
random.seed(7)


def tone(f0, f1, dur, decay=5.0, shape="sin"):
    n = int(SR * dur)
    ph = 0.0
    out = []
    for i in range(n):
        t = i / n
        ph += 2 * math.pi * (f0 + (f1 - f0) * t) / SR
        v = math.sin(ph) if shape == "sin" else (1.0 if math.sin(ph) > 0 else -1.0)
        out.append(v * math.exp(-decay * t) * min(1.0, i / 150))
    return out


def noise(dur, decay=8.0, lp=0.3, swell=False):
    n = int(SR * dur)
    y = 0.0
    out = []
    for i in range(n):
        y += lp * (random.uniform(-1, 1) - y)
        t = i / n
        e = math.sin(math.pi * t) if swell else math.exp(-decay * t)
        out.append(y * e)
    return out


def mix(*tracks):
    n = max(len(t[0]) for t in tracks)
    out = [0.0] * n
    for samples, gain in tracks:
        for i, s in enumerate(samples):
            out[i] += s * gain
    return out


def delay(samples, ms):
    return [0.0] * int(SR * ms / 1000) + samples


def save(name, samples):
    peak = max(1e-9, max(abs(s) for s in samples))
    frames = b"".join(
        struct.pack("<h", int(max(-1, min(1, s / peak * 0.9)) * 32767)) for s in samples
    )
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(frames)


def bell(freqs, dur, decay):
    return mix(*[(tone(f, f, dur, decay), 1.0 / (i + 1)) for i, f in enumerate(freqs)])


save("hit", mix((noise(0.14, 9, 0.5), 1.0), (tone(170, 55, 0.14, 9), 1.3)))
save("whoosh", noise(0.17, lp=0.22, swell=True))
save("shoot", mix((tone(1100, 260, 0.16, 6, "sq"), 0.35), (tone(900, 200, 0.16, 6), 0.8)))
save("block", mix((tone(320, 300, 0.12, 14, "sq"), 0.4), (tone(480, 470, 0.1, 16), 0.8), (noise(0.05, 10, 0.6), 0.5)))
save("parry", mix((bell([880, 1320, 1760, 2640], 0.6, 5), 1.0), (noise(0.04, 12, 0.7), 0.6)))
sweep = tone(120, 1500, 0.45, 0.0)
sweep = [s * (i / len(sweep)) for i, s in enumerate(sweep)]
save("super", mix((sweep, 0.7), (noise(0.5, 3, 0.4, swell=True), 0.5), (delay(tone(80, 28, 0.7, 3.5), 330), 1.4)))
save("boom", mix((tone(90, 25, 0.8, 4), 1.4), (noise(0.5, 5, 0.15), 0.8)))
save("combo", mix((tone(660, 660, 0.09, 6), 1.0), (delay(tone(990, 990, 0.16, 5), 70), 1.0)))
save("warn", tone(500, 900, 0.1, 3, "sq"))
save("jump", tone(250, 520, 0.1, 6))
save("hurt", mix((noise(0.2, 7, 0.25), 1.0), (tone(110, 45, 0.2, 6), 1.2)))
notes = [523, 659, 784, 1047]
win = []
for i, f in enumerate(notes):
    win = mix((win or [0.0], 1.0), (delay(tone(f, f, 0.5 if i == 3 else 0.2, 4), i * 130), 1.0))
save("win", win)
save("lose", mix((tone(400, 90, 0.7, 2.5, "sq"), 0.4), (tone(300, 70, 0.7, 2.5), 0.8)))
save("click", tone(800, 600, 0.05, 10))
print("sfx generated")
