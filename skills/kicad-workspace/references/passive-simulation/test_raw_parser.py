"""Synthetic parser exercises; never native evidence."""
import unittest,raw_parser as p
def raw(plot,flags,variables,rows):
 h=['Title: fixture','Date: test','Command: ngspice-44.2, Build test','Plotname: '+plot,'Flags: '+flags,'No. Variables: '+str(len(variables)),'No. Points: '+str(len(rows)),'Variables:']
 h.extend(f'{i} {v} {t}'for i,(v,t)in enumerate(variables));h.append('Values:')
 for i,row in enumerate(rows):
  h.append(f'{i} {row[0]}');h.extend(row[1:])
 return ('\n'.join(h)+'\n').encode()
class Tests(unittest.TestCase):
 def setUp(self):
  self.vars=[('v(out)','voltage')]
  self.sample=raw('Operating Point','real',self.vars,[['1.0']])
 def parse(self,b):return p.read_raw(b,'fixture','Operating Point','real',self.vars,1)
 def test_expected(self):self.assertEqual(self.parse(self.sample),[[1.]])
 def test_extra_plot(self):
  with self.assertRaises(ValueError):self.parse(self.sample+self.sample)
 def test_wrong_vector(self):
  with self.assertRaises(ValueError):self.parse(self.sample.replace(b'v(out)',b'v(in)'))
 def test_nonfinite(self):
  with self.assertRaises(ValueError):self.parse(self.sample.replace(b'1.0',b'NaN'))
 def test_wrong_plot(self):
  with self.assertRaises(ValueError):self.parse(self.sample.replace(b'Operating Point',b'Transient Analysis'))
 def test_extra_values(self):
  with self.assertRaises(ValueError):self.parse(self.sample+b'1 2\n')
 def test_bad_index(self):
  with self.assertRaises(ValueError):self.parse(self.sample.replace(b'\n0 1.0',b'\n1 1.0'))
 def test_complex(self):
  vars=[('frequency','frequency'),('v(out)','voltage')]
  a=raw('AC Analysis','complex',vars,[['10,0','0.5,-0.5']])
  self.assertEqual(p.read_raw(a,'fixture','AC Analysis','complex',vars,1),[[[10.,0.],[0.5,-0.5]]])
if __name__=='__main__':unittest.main()

