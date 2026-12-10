import json,sys,hashlib
from pathlib import Path
import openpyxl
p=Path(sys.argv[1]); w=openpyxl.load_workbook(p,data_only=False);s=w['Sheet1']
keys=['age','occupation','geolocation','education','dependents','marital_status','income_type','income_consistency','dti','slik','recent_credit','saving_pattern','payment_behaviour','digital_footprint','psychometric']
rows=[{'key':keys[r-3],'name':s.cell(r,2).value.strip(),'weight':s.cell(r,3).value,'source':f'Sheet1!B{r}:G{r}','bands':{str(v):s.cell(r,col).value for col,v in [(4,100),(5,75),(6,50),(7,25)]},'enabled':False,'requires_review':r<=9,'rules':[]} for r in range(3,18)]
Path('lib/v2').mkdir(parents=True,exist_ok=True)
Path('lib/v2/rac-source.json').write_text(json.dumps({'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'criteria':rows},indent=2,ensure_ascii=False),encoding='utf8')
print('Imported',len(rows),'criteria. Weight total',sum(r['weight'] for r in rows))
