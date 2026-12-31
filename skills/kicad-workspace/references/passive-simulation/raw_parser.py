"""Strict ngspice 44.2 ASCII raw parser for known passive fixture plots only."""
import math,re
MAX_RAW=512*1024
MAX_POINTS=4096
NUMBER=re.compile(r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?')
def req(v,m):
 if not v:raise ValueError(m)
def number(s):
 req(NUMBER.fullmatch(s) is not None,'invalid raw number')
 v=float(s);req(math.isfinite(v),'nonfinite raw');return v
def read_raw(raw,title,plot,flags,variables,expected_points=None):
 req(type(raw)is bytes and 0<len(raw)<MAX_RAW,'raw size')
 text=raw.decode('ascii');lines=text.splitlines();req(len(lines)>=10,'truncated raw')
 prefixes=['Title: ','Date: ','Command: ','Plotname: ','Flags: ','No. Variables: ','No. Points: ']
 req(all(lines[i].startswith(prefix)for i,prefix in enumerate(prefixes)),'raw headers')
 fields=[lines[i][len(prefix):].strip()for i,prefix in enumerate(prefixes)]
 req(fields[0]==title and fields[3]==plot and fields[4]==flags,'raw exact plot identity')
 req(fields[1] and len(fields[1])<100 and re.fullmatch(r'ngspice-44\.2, Build .{1,80}',fields[2]) is not None,'native raw provenance')
 req(fields[5].isascii() and fields[5].isdecimal() and int(fields[5])==len(variables),'variable count')
 req(fields[6].isascii() and fields[6].isdecimal() and 1<=int(fields[6])<=MAX_POINTS,'point cap');n=int(fields[6])
 req(expected_points is None or n==expected_points,'unexpected point count')
 req(lines[7]=='Variables:','variable section')
 index=8
 for i,(name,kind) in enumerate(variables):
  req(index<len(lines) and lines[index].split()==[str(i),name,kind],'exact variable name/type/order');index+=1
 req(index<len(lines) and lines[index]=='Values:','values section');index+=1
 rows=[]
 def value(token):
  if flags=='real':return number(token)
  parts=token.split(',');req(len(parts)==2,'complex vector shape');return [number(a)for a in parts]
 for i in range(n):
  req(index<len(lines),'truncated point');row=lines[index].split();req(len(row)==2 and row[0]==str(i),'point index/order');values=[value(row[1])];index+=1
  for _ in variables[1:]:
   req(index<len(lines),'truncated vector');row=lines[index].split();req(len(row)==1,'unexpected vector tokens');values.append(value(row[0]));index+=1
  rows.append(values)
 req(index==len(lines) or all(not line.strip() for line in lines[index:]),'trailing raw data')
 return rows
def rc_actual(op,ac,tran,points):
 title='approved ideal rc fixture'
 dc=read_raw(op,title,'Operating Point','real',[('v(out)','voltage')],1)
 f=read_raw(ac,title,'AC Analysis','complex',[('frequency','frequency'),('v(out)','voltage')],points)
 # ngspice's complex scale has an unused imaginary slot; permit only finite negligible padding.
 req(all(abs(row[0][1])<=1e-12 for row in f),'invalid AC imaginary scale')
 t=read_raw(tran,title,'Transient Analysis','real',[('time','time'),('v(out)','voltage')])
 return {'op_v':dc[0][0],'ac':[[row[0][0],row[1][0],row[1][1]]for row in f],'transient':t}
def divider_actual(op):
 rows=read_raw(op,'approved ideal passive divider','Operating Point','real',[('v(out)','voltage'),('i(v1)','current')],1)
 return {'vout_v':rows[0][0],'series_current_a':-rows[0][1]}

