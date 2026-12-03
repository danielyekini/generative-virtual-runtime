#!/usr/bin/env python3
"""Read-only Projects v2 context/route helper. Requires installer-resolved config.
No task claims, project writes, token handling or secret output. Agent handles mutations.
"""
import argparse,json,re,subprocess,os
from datetime import datetime,timezone
from pathlib import Path
from ops_state import clock, issue_key

QUERY='''query($id:ID!,$after:String){node(id:$id){... on ProjectV2{items(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{id isArchived fieldValues(first:100){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2SingleSelectField{name}}} ... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2Field{name}}} ... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2Field{name}}}}} content{... on Issue{number title body url state stateReason labels(first:100){nodes{name}}}}}}}}}'''
MEMBER_FIELDS='id isArchived project{id} fieldValues(first:100){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2SingleSelectField{name}}} ... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2Field{name}}} ... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2Field{name}}}}} content{... on Issue{number title body url state stateReason labels(first:100){nodes{name}}}}'
def gh(args,payload=None):
 from github_api import api,pages
 if args[:2]==['api','graphql']:v=api('graphql','POST',payload)
 elif args[:3]==['api','--paginate','--slurp']:v=pages(args[3])
 elif len(args)==2 and args[0]=='api':v=api(args[1])
 else:raise ValueError('Unsupported read-only API command')
 if isinstance(v,dict) and v.get('errors'):raise RuntimeError('GraphQL returned errors: '+str(v['errors'])[:400])
 return v
def resolve_repository(config):
 if not config.get('repository_id'):return config['repository']
 repository=gh(['api',f"repositories/{config['repository_id']}"])
 if str(repository.get('id'))!=str(config['repository_id']):raise RuntimeError('Repository identity mismatch')
 return repository['full_name']
def fetch_items(config):
 cursor=None;items=[]
 while True:
  v=gh(['api','graphql','--input','-'],{'query':QUERY,'variables':{'id':config['project']['id'],'after':cursor}})
  n=v['data']['node']
  if not n:raise RuntimeError('Project is not accessible')
  page=n['items'];items.extend(page['nodes'])
  if not page['pageInfo']['hasNextPage']:break
  cursor=page['pageInfo']['endCursor']
 expected={int(v['number']) for v in config.get('issues',{}).values()}
 missing=sorted(expected-{(i.get('content') or {}).get('number') for i in items})
 if missing:
  owner,name=config['repository'].split('/',1)
  fields=MEMBER_FIELDS
  selection=' '.join(f'i{number}:issue(number:{number}){{projectItems(first:100){{nodes{{{fields}}}}}}}' for number in missing)
  query='query($owner:String!,$name:String!){repository(owner:$owner,name:$name){'+selection+'}}'
  value=gh(['api','graphql','--input','-'],{'query':query,'variables':{'owner':owner,'name':name}})['data']['repository']
  ids={i['id'] for i in items}
  for number in missing:
   matches=[i for i in ((value.get('i'+str(number)) or {}).get('projectItems',{}).get('nodes',[])) if i['project']['id']==config['project']['id']]
   if len(matches)!=1:raise RuntimeError(f'Configured issue #{number} has no unique live Project membership.')
   if matches[0]['id'] not in ids:items.append(matches[0]);ids.add(matches[0]['id'])
 return items
def normalize(item):
 c=item.get('content') or {}
 if not c.get('number'):return None
 fields={v['field']['name']:v.get('name',v.get('number',v.get('text'))) for v in item.get('fieldValues',{}).get('nodes',[]) if v.get('field')}
 if isinstance(fields.get('Status'),str):fields['Status']=next((v for v in ('Candidate','Ready','In progress','Blocked','Human verification','Done','Deferred') if v.casefold()==fields['Status'].casefold()),fields['Status'])
 return {**c,'isArchived':item.get('isArchived',False),'key':issue_key(c.get('body')),'fields':fields,'labels':[l['name'] for l in c.get('labels',{}).get('nodes',[])]}
class QueueOrderConflict(ValueError):
 pass

def validate_keys(items):
 keys=[i['key'] for i in items if i and i.get('key')]
 if len(keys)!=len(set(keys)):raise ValueError('Duplicate stable issue keys; reconcile through owning orchestrator.')

def select(items,lane):
 validate_keys(items)
 bykey={i['key']:i for i in items if i and i['key']};eligible=[]
 for i in items:
  if not i:continue
  f=i['fields'];labels=i['labels']
  if i.get('isArchived') or 'audience:orchestrator' in labels or 'ops:clock' in labels:continue
  if f.get('Workstream','').lower()!=lane or f.get('Status')!='Ready' or i['state']!='OPEN':continue
  if f.get('Kind') in ('Milestone','Epic','Request','Review'):continue
  d=re.search(r'<!-- gvr-dependencies: ([^>]*) -->',i.get('body',''))
  if not d:continue # Unknown dependency readiness must not be guessed.
  deps=[s.strip() for s in d[1].split(',') if s.strip()]
  if any(not bykey.get(k) or bykey[k]['state']!='CLOSED' or bykey[k].get('stateReason')!='COMPLETED' for k in deps):continue
  eligible.append(i)
 if not eligible:
  return None
 if lane != 'product':
  return min(eligible, key=lambda i: (i['fields'].get('Priority','P3'), i['fields'].get('Queue order',999999), i['number']))
 if any(i['fields'].get('Priority') not in ('P0', 'P1', 'P2') for i in eligible):
  raise QueueOrderConflict('Assign a Product intake priority to each eligible Ready ticket.')
 priority = min(i['fields']['Priority'] for i in eligible)
 competing = [i for i in eligible if i['fields']['Priority'] == priority]
 if len(competing) == 1:
  return competing[0]
 orders = [i['fields'].get('Queue order') for i in competing]
 if None in orders or len(set(orders)) != len(orders):
  numbers = ', '.join('#' + str(i['number']) for i in competing)
  raise QueueOrderConflict(f'Product orchestrator must assign distinct Queue order positions in {priority}: {numbers}')
 return min(competing, key=lambda i: i['fields']['Queue order'])
def comments(config,number):
 pages=gh(['api','--paginate','--slurp',f"repos/{config['repository']}/issues/{number}/comments?per_page=100"])
 return [x for p in pages for x in p]
def request_flags(requests,lane,now=None):
 now=now or datetime.now(timezone.utc);own=[];need=[]
 for r in requests:
  labels=[x['name'] if isinstance(x,dict) else x for x in r.get('labels',[])]
  if 'audience:orchestrator' not in labels or 'request-to:'+lane not in labels:continue
  if r.get('state','open').lower()!='open':continue
  own.append(r);m=re.search(r'<!-- gvr-request -->\s*```json\s*(.*?)\s*```',r.get('body',''),re.S)
  meta=json.loads(m[1]) if m else {}
  due=False
  if meta.get('next_check_at'):
   due=datetime.fromisoformat(meta['next_check_at'].replace('Z','+00:00'))<=now
  if 'triage:pending' in labels or 'priority:p0' in labels or meta.get('blocks_active') or due:need.append(r)
 return own,need
def unacknowledged(requests,receipt,lane,session_id):
 if not receipt or receipt.get('lane')!=lane or not session_id or receipt.get('session_id')!=session_id:return requests
 covered=receipt.get('requests',{})
 return [r for r in requests if str(r['number']) not in covered or not r.get('updated_at') or covered[str(r['number'])]!=r['updated_at']]
def claims_and_handover(records,now=None,agent_id=None):
 now=now or datetime.now(timezone.utc);claim=None;handover=None
 for r in records:
  body=r.get('body','');m=re.search(r'<!-- gvr-claim -->\s*```json\s*(.*?)\s*```',body,re.S)
  if m:claim=json.loads(m[1])
  if '<!-- gvr-handover -->' in body:handover={'url':r.get('html_url'),'body':body[:12000]}
 recoverable=False
 if claim:
  expiry=claim.get('expires_at');expired=bool(expiry and datetime.fromisoformat(expiry.replace('Z','+00:00'))<=now)
  recoverable=claim.get('status')=='interrupted' or expired or bool(agent_id and claim.get('agent_id')==agent_id)
 return {'claim':claim,'recoverable':recoverable,'latest_handover':handover}
def recoverable_items(items, lane, read_comments, agent_id):
 recovery=[]
 for i in items:
  if i and not i.get('isArchived') and i['state']=='OPEN' and i['fields'].get('Status')=='In progress' and i['fields'].get('Workstream','').lower()==lane and 'audience:orchestrator' not in i['labels']:
   detail=claims_and_handover(read_comments(i['number']),agent_id=agent_id)
   if detail['recoverable'] or not detail['claim']:recovery.append({'issue':i,**detail})
 return recovery

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--config',default='docs/operations/config.json');ap.add_argument('--lane',choices=['engine','product'],required=True);ap.add_argument('--mode',choices=['route','context','inbox','intake-receipt'],default='route');ap.add_argument('--persona');ap.add_argument('--agent-id',default=os.getenv('GVR_AGENT_ID'));ap.add_argument('--session-id',default=os.getenv('GVR_RUN_ID'));ap.add_argument('--receipt');ap.add_argument('--tool-snapshot');a=ap.parse_args()
 c=json.loads(Path(a.config).read_text())
 if not c.get('installed') or not c['project'].get('id'):raise SystemExit('Installation incomplete: verify live Project and routing config.')
 if a.tool_snapshot:
  from tool_source import load as load_tools,comments as tool_comments
  source=load_tools(a.tool_snapshot,c);items=source['items'];requests=source['requests']
  read_comments=lambda number:tool_comments(source,number)
 else:
  c['repository']=resolve_repository(c)
  items=[normalize(i) for i in fetch_items(c)]
  pages=gh(['api','--paginate','--slurp',f"repos/{c['repository']}/issues?state=open&labels=kind%3Arequest&per_page=100"])
  requests=[x for p in pages for x in p if 'pull_request' not in x]
  read_comments=lambda number:comments(c,number)
 all_mail,mail=request_flags(requests,a.lane)
 if a.mode=='intake-receipt':
  if a.persona!=a.lane+'-orchestrator' or not a.session_id or not a.receipt:raise SystemExit('Require owning orchestrator, generated session ID and transient receipt path.')
  if any('triage:pending' in [x['name'] if isinstance(x,dict) else x for x in r.get('labels',[])] for r in mail):raise SystemExit('Disposition pending requests before acknowledging intake.')
  # Called only after actual orchestrator disposition/reassessment; this is not
  # a substitute for it. Updated requests invalidate the clearance immediately.
  value={'lane':a.lane,'session_id':a.session_id,'requests':{str(r['number']):r.get('updated_at') for r in mail}}
  p=Path(a.receipt);p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(value));print(json.dumps({'intake_receipt_written':True}));return
 receipt=json.loads(Path(a.receipt).read_text()) if a.receipt and Path(a.receipt).is_file() else None
 mail=unacknowledged(mail,receipt,a.lane,a.session_id)
 number=c['clocks'][a.lane]['issue_number']
 state=clock(read_comments(number),a.lane,c['clocks'][a.lane]['review_every'])
 recovery = [] if mail or state['review_due'] else recoverable_items(items, a.lane, read_comments, a.agent_id)
 if recovery:
  validate_keys(items)
 queue_conflict=None
 selected=None
 if a.lane=='product' and not recovery:
  try:
   selected=select(items,a.lane)
  except QueueOrderConflict as error:
   queue_conflict=str(error)
 if a.mode=='inbox':
  if a.persona!=a.lane+'-orchestrator':raise SystemExit('Use owning orchestrator persona for inbox mode. This is routing, not security isolation.')
  print(json.dumps({'clock':state,'requests':all_mail,'queue_order_conflict':queue_conflict},indent=2));return
 if a.mode=='route':print(json.dumps({'lane':a.lane,'intake_required':bool(mail or queue_conflict),'queue_order_review_required':bool(queue_conflict),'review_due':state['review_due'],'unreviewed_count':state['unreviewed_count']},indent=2));return
 if mail or state['review_due']:raise SystemExit('Route to owning orchestrator intake/review first; raw requests are excluded from worker context.')
 if queue_conflict:raise SystemExit(queue_conflict)
 if recovery:
  selected=None
 elif a.lane!='product':
  selected=select(items,a.lane)
 detail=claims_and_handover(read_comments(selected['number']),agent_id=a.agent_id) if selected else None
 print(json.dumps({'lane':a.lane,'recoverable_candidates':recovery,'reconcile_recovery_before_new_claim':bool(recovery),'selected_issue':selected,'selected_issue_context':detail,'dependency_and_claim_readback_required':True,'context_paths':list(dict.fromkeys(['https://app.notion.com/p/41f0c600341a81c29928f8467248f25d'] + re.findall(r'https://app\.notion\.com/p/[0-9a-f]{32}', (selected or {}).get('body',''))))},indent=2))
if __name__=='__main__':main()
