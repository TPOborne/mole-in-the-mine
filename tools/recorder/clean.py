"""Turn the recordings in sounds/ into the game's sound files: python tools/recorder/clean.py
Takes out rumble and background noise, trims, evens out the loudness, and writes apps/client/public/sounds.
The recordings themselves are never changed. Needs numpy."""
import glob, os, re, wave
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SRC, OUT = os.path.join(ROOT, 'sounds'), os.path.join(ROOT, 'apps', 'client', 'public', 'sounds')
RATE = 48000
# Rumble below this many Hz is removed, and how loud the sound should be in the game (dB).
# Sounds that play all the time are kept quieter than the big moments.
SETTINGS = {
    'place': (55, -19), 'draw': (180, -29), 'discard': (150, -23), 'undo': (180, -24), 'map': (250, -24), 'slide': (160, -24),
    'break': (120, -17), 'fix': (120, -18), 'rocks': (90, -17), 'gold': (400, -18), 'coal': (35, -15), 'turn': (280, -20), 'point': (100, -11), 'fail': (60, -17),
}

def read(path):
    w = wave.open(path)
    d = np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32768
    return stretch(d, w.getframerate() / RATE)

def write(name, d):
    w = wave.open(os.path.join(OUT, name + '.wav'), 'wb')
    w.setparams((1, 2, RATE, 0, 'NONE', ''))
    w.writeframes((np.clip(d, -1, 1) * 32767).astype('<i2').tobytes())
    w.close()

def stretch(d, speed):
    """Play faster (higher) or slower (lower)."""
    n = max(2, int(len(d) / speed))
    return np.interp(np.arange(n) * speed, np.arange(len(d)), d)

def cut_lows(d, hz):
    pad = RATE // 4
    s = np.fft.rfft(np.pad(d, pad))
    f = np.fft.rfftfreq(len(d) + 2 * pad, 1 / RATE)
    return np.fft.irfft(s / np.sqrt(1 + (hz / np.maximum(f, 1e-3)) ** 8), len(d) + 2 * pad)[pad:pad + len(d)]

def denoise(d, size=768, hop=192):
    """Learn the steady background from the quietest moments, then turn down whatever is no louder than that."""
    win = np.hanning(size + 1)[:-1]
    x = np.pad(d, size)
    at = range(0, len(x) - size, hop)
    spec = np.array([np.fft.rfft(x[i:i + size] * win) for i in at])
    power = np.abs(spec) ** 2
    real = np.array([i >= size and i + size <= size + len(d) for i in at])
    loud = power.sum(1)
    order = [i for i in np.argsort(loud) if real[i]]
    noise = np.median(power[order[:max(4, len(order) // 5)]], axis=0)
    noise = np.convolve(noise, np.ones(7) / 7, 'same') * 1.4
    gain = np.clip(1 - 2.5 * noise / np.maximum(power, 1e-12), 0.03, 1)
    # Smooth across time and pitch, or the leftovers sound like chirping.
    gain = np.apply_along_axis(lambda g: np.convolve(np.pad(g, 1, 'edge'), [.25, .5, .25], 'valid'), 0, gain)
    gain = np.apply_along_axis(lambda g: np.convolve(np.pad(g, 2, 'edge'), np.ones(5) / 5, 'valid'), 1, gain)
    out, total = np.zeros(len(x)), np.zeros(len(x))
    for k, i in enumerate(at):
        out[i:i + size] += np.fft.irfft(spec[k] * gain[k], size) * win
        total[i:i + size] += win ** 2
    return (out / np.maximum(total, 1e-6))[size:size + len(d)]

def rms(d, ms=40):
    k = max(1, min(len(d), RATE * ms // 1000))
    return np.sqrt(np.convolve(d ** 2, np.ones(k) / k, 'valid').max())

def trim(d, below=0.012):
    env = np.convolve(np.abs(d), np.ones(240) / 240, 'same')
    on = np.where(env > env.max() * below)[0]
    d = d[max(0, on[0] - 240):on[-1] + 1200].copy()
    a, b = min(120, len(d) // 4), min(2400, len(d) // 3)
    d[:a] *= np.linspace(0, 1, a)
    d[-b:] *= np.linspace(1, 0, b) ** 1.5
    return d

def level(d, db):
    d = d * 10 ** (db / 20) / rms(d)
    top = np.abs(d).max()
    # Round off peaks rather than clipping them.
    return np.tanh(d / 0.9) * 0.9 if top > 0.7 else d

def speaker_friendly(d):
    """Phone speakers cannot play very low notes, so add the overtones that let you hear them anyway."""
    n = d / np.abs(d).max()
    extra = cut_lows(np.tanh(n * 5) + 0.6 * np.abs(np.tanh(n * 3)), 160)
    return n + extra * 0.7

def clean(path, name):
    d = trim(denoise(cut_lows(read(path), SETTINGS[name][0])))
    s, f = np.abs(np.fft.rfft(d)) ** 2, np.fft.rfftfreq(len(d), 1 / RATE)
    return trim(speaker_friendly(d)) if s[f < 200].sum() > s.sum() * 0.5 else d

def join(*parts):
    out = np.zeros(max(int(at * RATE) + len(d) for at, d in parts))
    for at, d in parts:
        i = int(at * RATE)
        out[i:i + len(d)] += d
    return out

takes = {}
for path in sorted(glob.glob(os.path.join(SRC, '*.wav')), key=lambda p: [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', p)]):
    m = re.match(r'([a-z]+)-\d+\.wav$', os.path.basename(path))
    if m and m[1] in SETTINGS:
        takes.setdefault(m[1], []).append(clean(path, m[1]))

# Until they are recorded, make the four card moves out of the one card slide.
if 'slide' in takes:
    s = takes['slide'][0] / rms(takes['slide'][0])
    head = trim(s[:int(RATE * .3)])
    made = {
        'draw': stretch(head, 1.3),
        'discard': join((0, stretch(s, .92) * .8), (.16, takes['place'][0] / rms(takes['place'][0]) * .7)) if 'place' in takes else stretch(s, .85),
        'undo': trim(stretch(s, 1.12)[::-1]),
        'map': cut_lows(join((0, stretch(head, 1.7)), (.13, stretch(head, 1.45) * .8), (.27, stretch(head, 1.9) * .6)), 700),
    }
    for name, d in made.items():
        takes.setdefault(name, [d])
    del takes['slide']

# Finished clips, in sounds/clips/<name>.wav, are used as they are in place of any recording.
for path in glob.glob(os.path.join(SRC, 'clips', '*.wav')):
    name = os.path.basename(path)[:-4]
    if name in SETTINGS:
        takes[name] = [read(path)]

os.makedirs(OUT, exist_ok=True)
for old in glob.glob(os.path.join(OUT, '*.wav')):
    os.remove(old)
files = {}
for name, list_ in takes.items():
    for i, d in enumerate(list_):
        files.setdefault(name, []).append(f'{name}-{i + 1}')
        d = level(d, SETTINGS[name][1])
        write(files[name][-1], d)
        print(f'{files[name][-1]:11} {len(d) / RATE:.2f}s  peak {np.abs(d).max():.2f}')
with open(os.path.join(ROOT, 'apps', 'client', 'src', 'soundFiles.ts'), 'w', newline='\n') as f:
    f.write('// Made by tools/recorder/clean.py from the recordings. Several files for one sound are played in turn.\n')
    f.write('export const SOUND_FILES: Record<string, string[]> = {\n')
    for name in sorted(files):
        f.write(f"  {name}: [{', '.join(repr(x) for x in files[name])}],\n")
    f.write('};\n')
