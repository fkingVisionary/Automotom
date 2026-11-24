"""rng-v1, as research/r-a1/preregistration/validation-config.json defines it: a reference
implementation in Python, independent of the TypeScript engine, for its known-answer vectors.

  python3 -I -B research/r-a1/tools/rng_v1.py "seed string" [count]

next32 and uniform are exact in any language. normal uses the host's natural logarithm, so
across languages it can differ in the last bit (Python's math.log and V8's Math.log differ
by one ulp on a few per cent of inputs).
"""
import math, struct, sys

M64 = (1 << 64) - 1
M32 = (1 << 32) - 1


def fnv1a64(text):
    h = 0xCBF29CE484222325
    for byte in text.encode("utf-8"):
        h ^= byte
        h = (h * 0x100000001B3) & M64
    return h


class SplitMix64:
    def __init__(self, x):
        self.x = x

    def next(self):
        self.x = (self.x + 0x9E3779B97F4A7C15) & M64
        z = self.x
        z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & M64
        z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & M64
        return z ^ (z >> 31)


def rotl(v, k):
    return ((v << k) | (v >> (32 - k))) & M32


class RngV1:
    def __init__(self, seed):
        self.hash = fnv1a64(seed)
        sm = SplitMix64(self.hash)
        self.o1, self.o2 = sm.next(), sm.next()
        self.s = [self.o1 & M32, self.o1 >> 32, self.o2 & M32, self.o2 >> 32]
        self.spare = None

    def next32(self):
        s = self.s
        result = (rotl((s[1] * 5) & M32, 7) * 9) & M32
        t = (s[1] << 9) & M32
        s[2] ^= s[0]
        s[3] ^= s[1]
        s[1] ^= s[2]
        s[0] ^= s[3]
        s[2] ^= t
        s[3] = rotl(s[3], 11)
        return result

    def uniform(self):
        a = self.next32() >> 5
        b = self.next32() >> 6
        return (a * 67108864 + b) / 9007199254740992.0

    def normal(self):
        if self.spare is not None:
            value, self.spare = self.spare, None
            return value
        while True:
            u = 2.0 * self.uniform() - 1.0
            v = 2.0 * self.uniform() - 1.0
            s = u * u + v * v
            if 0.0 < s < 1.0:
                break
        f = math.sqrt(-2.0 * math.log(s) / s)
        self.spare = v * f
        return u * f


def hexfloat(x):
    return struct.pack(">d", x).hex()


def vectors(seed, count=5):
    a = RngV1(seed)
    state = [f"0x{w:08x}" for w in a.s]
    next32 = [a.next32() for _ in range(count)]
    b = RngV1(seed)
    uniforms = [b.uniform() for _ in range(3)]
    c = RngV1(seed)
    normals = [c.normal() for _ in range(3)]
    return dict(
        seed=seed,
        fnv1a64=f"0x{a.hash:016x}",
        splitmix64=[f"0x{a.o1:016x}", f"0x{a.o2:016x}"],
        state=state,
        next32=next32,
        uniforms=uniforms,
        uniformsHex=[hexfloat(x) for x in uniforms],
        normals=normals,
        normalsHex=[hexfloat(x) for x in normals],
    )


if __name__ == "__main__":
    import json
    print(json.dumps(vectors(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 5), indent=2))
