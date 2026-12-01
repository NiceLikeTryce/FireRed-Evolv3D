"""Build the dual-input download from the already verified release patch."""
import gzip
from hashlib import sha256

# Pairs of (decoded runtime patch offset, English Emerald offset). These spans
# are inside long identical runs in the two verified inputs. Other regional
# Emerald ROMs can locate the same data by content rather than absolute offset.
PATCH_HASH = "e5b0dc728ec18e2fc2e0e783bda5662947968dff6088fb8fe62f92ee441598a8"
SPANS = (
    (3_783_556, 11_607_651, 49_152),
    (14_899_927, 7_632_643, 196_608),
    (15_524_618, 8_257_359, 196_608),
    (16_093_703, 8_832_181, 98_304),
)

def prepare_emerald_recipe(manifest, assets):
    if manifest.get("runtime_patch_sha256") != PATCH_HASH:
        return
    payload = gzip.decompress((assets / "runtime-update.bps.gz").read_bytes())
    if sha256(payload).hexdigest() != PATCH_HASH:
        raise ValueError("The decoded runtime patch differs from this Emerald recipe.")
    remainder = bytearray()
    parts = []
    cursor = 0
    for position, source, size in SPANS:
        block = payload[position:position + size]
        remainder.extend(payload[cursor:position])
        parts.append(dict(position=position, source=source, size=size,
                          prefix=block[:12].hex(), sha256=sha256(block).hexdigest()))
        cursor = position + size
    remainder.extend(payload[cursor:])
    data = gzip.compress(remainder, compresslevel=9, mtime=0)
    name = "runtime-emerald-remainder.gz"
    (assets / name).write_bytes(data)
    manifest["emerald_input"] = dict(file=name, size=len(data), decoded_size=len(remainder),
                                     sha256=sha256(data).hexdigest(), parts=parts)
