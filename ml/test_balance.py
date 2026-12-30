"""Local integration checks. Requires frozen splits and the two finished precursor adapters."""
import unittest
import json
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory
from collections import Counter
import balance_queue as q


class QueueTests(unittest.TestCase):
    def test_lock(self):
        with q.guard(0) as sock:
            with self.assertRaises(OSError):
                q.guard(sock.getsockname()[1])

    def test_handoff(self):
        meta = dict(parent="parent")
        with TemporaryDirectory() as d, patch.object(q,"PARENT",Path(d)):
            q.write(q.PARENT/"dataset.json",dict(splits=dict(train=dict(modes={"a":10000}))))
            status = dict(run="parent", total=10000, completed=10000, mode="a", modes={"a":[10000,10000]})
            f = q.PARENT/"status.json"
            q.write(f,status)
            self.assertFalse(q.ready(meta))
            q.write(f,dict(status,mode="finished"))
            self.assertTrue(q.ready(meta))
            for update in [dict(run="different"),dict(total=9999),dict(mode="finished",completed=5),
                           dict(mode="finished",modes={"a":[1,10000]})]:
                q.write(f,{**status,**update})
                with self.assertRaises(RuntimeError):
                    q.ready(meta)

    def test_training_records(self):
        meta, _, _ = q.preflight()
        prior = set()
        for parent in (q.PARENT,q.OUT):
            for split in ["train","dev","test"]:
                with (parent/(split+".jsonl")).open(encoding="utf8") as stream:
                    seen=Counter()
                    tokens=0
                    for line in stream:
                        row=json.loads(line)
                        if parent == q.OUT:
                            self.assertNotIn(row["group"],prior)
                            self.assertEqual(row["split"],split)
                            self.assertTrue(5 < row["tokens"] < row["length"] <= 768)
                            self.assertEqual(row["messages"],[dict(role="user",content=row["q"]),
                                                              dict(role="assistant",content=row["a"])])
                            self.assertNotEqual(row["q"],row["a"])
                            if row["source"] == "openai/grade-school-math":
                                self.assertNotIn("<<",row["a"])
                                self.assertNotIn("####",row["a"])
                                self.assertEqual(row["license"],"MIT")
                            else:
                                self.assertNotEqual(row["question"]["author"],row["answer"]["author"])
                                self.assertTrue(row["answer"]["license"].startswith("CC BY-SA "))
                            seen[row["mode"]]+=1
                            tokens+=row["tokens"]
                        prior.add(row["group"])
                    if parent == q.OUT:
                        self.assertEqual(seen,meta["splits"][split]["modes"])
                        self.assertEqual(tokens,meta["splits"][split]["tokens"])

    def test_parent_digest(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            base=root/"aven-finance"
            dest=base/"a"/"financiality"
            dest.mkdir(parents=True)
            weight=dest/"adapter_model.safetensors"
            weight.write_bytes(b"fixture")
            state=dict(mode="financiality",run="r",seen=2,total=2,steps=1,layers=list(range(22,28)),
                       checkpoint="a/financiality",sha=q.sha(weight))
            q.write(base/"progress.json",state)
            self.assertEqual(q.source_weight(root,"financiality","r",2)[1],weight)
            weight.write_bytes(b"changed")
            with self.assertRaises(RuntimeError):
                q.source_weight(root,"financiality","r",2)


if __name__ == "__main__":
    unittest.main()
