import unittest,json,random
from stream_guard import Guard
def check_bytes(data, chunks=None, **kwargs):
    g=Guard(**kwargs)
    for chunk in chunks if chunks is not None else [data]:
        out=g.feed(chunk)
        if out.status=="REJECT": return out
    return g.finish()
class Test(unittest.TestCase):
    def test_duplicate_early(self):
        g=Guard(); self.assertEqual(g.feed(b'{"segments":[{"end":[1,2],').status,"PENDING")
        self.assertEqual(g.feed(b'"end"').reason,"duplicate_key")
        self.assertEqual(g.feed(b':3}]}').reason,"duplicate_key")
    def test_unicode_keys(self):
        for raw in (b'{"end":1,"\\u0065nd":2}',b'{"\\ud83d\\ude00":1,"\xf0\x9f\x98\x80":2}',
                    b'{"a\\/b":1,"a/b":2}',b'{"a\\n":1,"a\\u000a":2}'):
            for i in range(len(raw)+1):
                self.assertEqual(check_bytes(raw,[raw[:i],raw[i:]]).reason,"duplicate_key")
    def test_nested_scopes(self):
        raw=b'{"a":[{"end":1},{"end":2}],"end":{"end":3},"A":4}'
        self.assertEqual(check_bytes(raw,[bytes([b]) for b in raw]).status,"VALID_SYNTAX")
    def test_literals_numbers_strings(self):
        raw=b'{"n":[-0,0.5,1E-2,3e+4,true,false,null,"x\\\"y","\\u00e9"],"z":{}}'
        for i in range(len(raw)+1):
            self.assertEqual(check_bytes(raw,[raw[:i],raw[i:]]).status,"VALID_SYNTAX")
    def test_invalid_prefix(self):
        for raw in (b'[',b'null',b'{"a" 1',b'{"a":01',b'{"a":NaN',b'{"a":1.e',b'{"a":truex',
                    b'{"a":[1,]',b'{"a":1,}',b'{"a":"\\q',b'{"a":"\\u0z',b'{"a":"\x01',b'{}{}'):
            self.assertEqual(Guard().feed(raw).status,"REJECT",raw)
    def test_incomplete_pending(self):
        for raw in (b'',b'  ',b'{',b'{"a"',b'{"a":',b'{"a":-',b'{"a":1E+',b'{"a":tru',b'{"a":"\\u0',
                    b'{"a":[1,',b'{"a":{',b'{"a":"\xf0\x9f'):
            g=Guard(); self.assertEqual(g.feed(raw).status,"PENDING",raw)
            self.assertEqual(g.finish().status,"REJECT",raw)
    def test_utf8(self):
        self.assertEqual(Guard().feed(b'{"\xff').reason,"invalid_utf8")
        self.assertEqual(check_bytes(b'{"\\ud800":1}').status,"REJECT")
        self.assertEqual(Guard().feed(b'{}\xc2').status,"REJECT")
    def test_partial_non_ascii_outside_string(self):
        for raw in (b"\xc2",b'{"a":\xc2',b'{"a":"\\\xc2',b'{"a":"\\u\xc2'):
            self.assertEqual(Guard().feed(raw).status,"REJECT")
    def test_chunk_bounds(self):
        self.assertEqual(Guard(max_bytes=4).feed(b'{"a":').reason,"byte_limit")
        self.assertEqual(Guard(max_depth=1).feed(b'{"a":{').reason,"depth_limit")
        self.assertEqual(Guard(max_keys=1).feed(b'{"a":1,"b"').reason,"key_limit")
        self.assertEqual(Guard().feed(b'{"'+b'x'*4097+b'"').reason,"key_limit")
    def test_complete_prefix_not_accept(self):
        g=Guard();self.assertEqual(g.feed(b'{}').status,"COMPLETE_PREFIX")
        self.assertEqual(g.feed(b' \n').status,"COMPLETE_PREFIX")
        self.assertEqual(g.finish().status,"VALID_SYNTAX")
        self.assertEqual(g.feed(b'x').reason,"after_finish")
    def test_invalid_type(self):
        self.assertEqual(Guard().feed("not bytes").reason,"invalid_input")
        with self.assertRaises(ValueError): Guard(max_bytes=True)
    def test_random_valid_objects(self):
        rng=random.Random(743)
        vals=[None,True,False,-1,0,1.25,-2.5e10,"😀","a\\b","\n",[],{}]
        for _ in range(100):
            obj={"k"+str(i):rng.choice(vals) for i in range(rng.randint(0,12))}
            raw=json.dumps(obj,ensure_ascii=rng.choice([True,False])).encode()
            self.assertEqual(check_bytes(raw,[bytes([b]) for b in raw]).status,"VALID_SYNTAX")
    def test_no_content_in_observation(self):
        out=Guard().feed(b'{"secret-key":1,"secret-key"')
        self.assertNotIn("secret-key",repr(out));self.assertTrue(out.advisory_only)
if __name__=="__main__": unittest.main()
