"""Opt-in raw JSON object prefix validator, advisory only; no transport or I/O."""
import codecs
import json
from dataclasses import dataclass

WS = " \t\r\n"
HEX = "0123456789abcdefABCDEF"
DIGIT = "0123456789"
MAX_BYTES = 256 * 1024
MAX_DEPTH = 32
MAX_KEYS = 4096
MAX_KEY_CHARS = 4096

@dataclass(frozen=True, slots=True)
class Observation:
    status: str  # PENDING, COMPLETE_PREFIX, VALID_SYNTAX, REJECT
    reason: str | None = None
    advisory_only: bool = True

class _Reject(Exception): pass

class _Frame:
    __slots__ = ("kind","state","keys")
    def __init__(self, kind):
        self.kind = kind
        self.state = "first"
        self.keys = set() if kind == "object" else None

class Guard:
    """One visible machine-output stream. Only exact bytes; never a chat/reasoning stream."""
    def __init__(self, *, max_bytes=MAX_BYTES, max_depth=MAX_DEPTH, max_keys=MAX_KEYS):
        for value, limit in ((max_bytes,MAX_BYTES),(max_depth,MAX_DEPTH),(max_keys,MAX_KEYS)):
            if type(value) is not int or not 1 <= value <= limit:
                raise ValueError("invalid guard bounds")
        self._max_bytes=max_bytes; self._max_depth=max_depth; self._max_keys=max_keys
        self._bytes=0; self._keys=0; self._stack=[]
        self._decoder=codecs.getincrementaldecoder("utf-8")("strict")
        self._started=False; self._done=False; self._finished=False; self._error=None
        self._mode=None; self._key=False; self._string=[]; self._escape=False; self._hex=0
        self._literal=""; self._num=""
    def _fail(self, reason="invalid_json"):
        raise _Reject(reason)
    def _push(self, kind):
        if len(self._stack)>=self._max_depth: self._fail("depth_limit")
        self._stack.append(_Frame(kind))
    def _complete_value(self):
        if not self._stack: self._done=True
        else:
            f=self._stack[-1]
            if f.state != "value": self._fail()
            f.state="comma"
    def _close(self):
        self._stack.pop()
        self._complete_value()
    def _begin_string(self,key):
        self._mode="string"; self._key=key; self._string=['"']; self._escape=False; self._hex=0
    def _string_char(self,c):
        self._string.append(c)
        if self._hex:
            if c not in HEX: self._fail()
            self._hex-=1
            return
        if self._escape:
            self._escape=False
            if c=="u": self._hex=4
            elif c not in '"\\/bfnrt': self._fail()
            return
        if c=="\\": self._escape=True
        elif c=='"':
            try:
                decoded=json.loads("".join(self._string))
                decoded.encode("utf-8","strict")  # reject unpaired escaped surrogates
            except (ValueError,UnicodeError): self._fail()
            self._string=[]; self._mode=None
            if self._key:
                if len(decoded)>MAX_KEY_CHARS: self._fail("key_limit")
                f=self._stack[-1]
                if decoded in f.keys: self._fail("duplicate_key")
                self._keys+=1
                if self._keys>self._max_keys: self._fail("key_limit")
                f.keys.add(decoded); f.state="colon"
            else: self._complete_value()
        elif ord(c)<32: self._fail()
    def _value_start(self,c):
        if c=="{": self._push("object")
        elif c=="[": self._push("array")
        elif c=='"': self._begin_string(False)
        elif c in "tfn":
            self._mode="literal"; self._literal={"t":"rue","f":"alse","n":"ull"}[c]
        elif c=="-" or c in DIGIT:
            self._mode="number"; self._num="minus" if c=="-" else "zero" if c=="0" else "int"
        else: self._fail()
    def _number_char(self,c):
        state=self._num
        if state=="minus":
            if c in DIGIT: self._num="zero" if c=="0" else "int"; return True
        elif state=="zero":
            if c==".": self._num="dot"; return True
            if c in "eE": self._num="exp"; return True
        elif state=="int":
            if c in DIGIT: return True
            if c==".": self._num="dot"; return True
            if c in "eE": self._num="exp"; return True
        elif state=="dot":
            if c in DIGIT: self._num="frac"; return True
        elif state=="frac":
            if c in DIGIT: return True
            if c in "eE": self._num="exp"; return True
        elif state=="exp":
            if c in "+-": self._num="exp_sign"; return True
            if c in DIGIT: self._num="exp_digits"; return True
        elif state=="exp_sign":
            if c in DIGIT: self._num="exp_digits"; return True
        elif state=="exp_digits":
            if c in DIGIT: return True
        if state in ("zero","int","frac","exp_digits") and c in WS+",]}":
            self._mode=None; self._complete_value()
            return False
        self._fail()
    def _char(self,c):
        if self._mode=="string": self._string_char(c); return
        if self._mode=="literal":
            if not self._literal or c!=self._literal[0]: self._fail()
            self._literal=self._literal[1:]
            if not self._literal: self._mode=None; self._complete_value()
            return
        if self._mode=="number" and self._number_char(c): return
        if c in WS: return
        if self._done: self._fail()
        if not self._started:
            if c!="{": self._fail()
            self._started=True; self._push("object"); return
        f=self._stack[-1]
        if f.kind=="object":
            if f.state in ("first","key"):
                if c=="}" and f.state=="first": self._close()
                elif c=='"': self._begin_string(True)
                else: self._fail()
            elif f.state=="colon":
                if c!=":": self._fail()
                f.state="value"
            elif f.state=="value": self._value_start(c)
            elif f.state=="comma":
                if c=="}": self._close()
                elif c==",": f.state="key"
                else: self._fail()
        elif f.state in ("first","value"):
            if c=="]" and f.state=="first": self._close()
            else: f.state="value"; self._value_start(c)
        elif f.state=="comma":
            if c=="]": self._close()
            elif c==",": f.state="value"
            else: self._fail()
    def _reject(self,reason):
        if self._error is None: self._error=reason
        self._stack.clear(); self._string.clear()
        self._decoder.reset()
        return Observation("REJECT",self._error)
    def feed(self,chunk):
        if self._error is not None: return Observation("REJECT",self._error)
        if self._finished: return self._reject("after_finish")
        if type(chunk) is not bytes: return self._reject("invalid_input")
        if len(chunk)>self._max_bytes-self._bytes: return self._reject("byte_limit")
        self._bytes+=len(chunk)
        try:
            for c in self._decoder.decode(chunk,final=False): self._char(c)
        except UnicodeError: return self._reject("invalid_utf8")
        except _Reject as exc: return self._reject(exc.args[0])
        # Complete JSON is only a prefix until the provider finish is observed.
        # A partial non-ASCII codepoint is legal only inside an ordinary string.
        if self._decoder.getstate()[0] and (self._mode!="string" or self._escape or self._hex):
            return self._reject("invalid_json")
        return Observation("COMPLETE_PREFIX" if self._done else "PENDING")
    def finish(self):
        if self._error is not None: return Observation("REJECT",self._error)
        if self._finished: return Observation("VALID_SYNTAX")
        try:
            for c in self._decoder.decode(b"",final=True): self._char(c)
        except UnicodeError: return self._reject("invalid_utf8")
        except _Reject as exc: return self._reject(exc.args[0])
        if not self._done or self._mode is not None: return self._reject("incomplete_json")
        self._finished=True
        return Observation("VALID_SYNTAX")
