"""Convert only the pinned Dec 29 adapters. Requires gguf 0.19.0 and numpy."""
import json
from pathlib import Path
import sys
import gguf
import numpy as np
from portable import RELEASE, WEIGHT, digest, require, regular


def convert(root, destination):
    for name, _, expected in RELEASE.values():
        source = root / name / WEIGHT
        require(regular(source) and digest(source) == expected, "Unexpected adapter")
        data = source.read_bytes()
        offset = 8 + int.from_bytes(data[:8], "little")
        header = json.loads(data[8:offset])
        writer = gguf.GGUFWriter(destination / (name + ".gguf"), "qwen3")
        writer.add_type("adapter")
        writer.add_string("adapter.type", "lora")
        writer.add_float32("adapter.lora.alpha", 16.0)
        writer.add_name(name)
        for layer in range(22, 28):
            for proj in ("q", "v"):
                for side in ("A", "B"):
                    key = f"base_model.model.model.layers.{layer}.self_attn.{proj}_proj.lora_{side}.weight"
                    tensor = header.pop(key)
                    start, end = tensor["data_offsets"]
                    require(tensor["dtype"] == "F32", "Unexpected type")
                    values = np.frombuffer(data[offset+start:offset+end], dtype="<f4").reshape(tensor["shape"])
                    writer.add_tensor(f"blk.{layer}.attn_{proj}.weight.lora_{side.lower()}", values)
        require(set(header) <= {"__metadata__"}, "Extra tensors")
        writer.write_header_to_file()
        writer.write_kv_data_to_file()
        writer.write_tensors_to_file()
        writer.close()


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "public" / "models"
    target.mkdir(exist_ok=True)
    convert(Path(sys.argv[1]), target)
