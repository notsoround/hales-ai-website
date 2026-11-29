"""Disposable actual account HTTP/food/chat backend, synthetic provider only."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import traceback

p = argparse.ArgumentParser()
p.add_argument('--backend-source', required=True)
p.add_argument('--output', required=True)
args = p.parse_args()
sys.path.insert(0, args.backend_source)
import cupcake_account_voice_runtime_tests as voice
import cupcake_accounts as accounts
import cupcake_food as food
import cupcake_food_ownership as ownership
import cupcake_account_quick_chat as chat_module

def private(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as target:
        json.dump(value, target)

out = Path(args.output);out.mkdir(parents=True, exist_ok=True)
fixture = voice.Tests()
fixture.setUp()
f = fixture.f
f.now = time.time()
for owner in f.cookies:
    f.cookies[owner] = f.login(owner)[0]
food._init(f.store)
accounts.migrate_database(f.store.db, {table: 'synthetic local test' for table in ownership.FOOD_TABLES}, archive=True)
ownership.migrate_owned_image_uniqueness(f.store.db, apply=True, writers_paused=True)
stamp = datetime.now(timezone.utc).isoformat()
speech = 'I ate synthetic oats just now, 321 calories. Please log it.'
original_end = fixture.provider.end
def end(call):
    result = original_end(call)
    fixture.provider.records[call['id']].update(startedAt=stamp, endedAt=stamp,
        artifact={'transcript':'User: '+speech+'\nAI: You can review it after this talk.',
                  'messages':[{'role':'user','message':speech},{'role':'bot','message':'You can review it after this talk.'}]})
    return result
fixture.provider.end = end
session = fixture.start()
fixture.call('end', {'session_id':session['sessionId']})
reply = 'Review this synthetic meal before saving.\n```cupcake-action\n'+json.dumps({
    'type':'log_meal','description':'Synthetic oats','when':stamp,'calories':321})+'\n```'
def provider(payload):
    f.calls.append(payload)
    return {'ok':True,'reply':reply,'model':'synthetic-local-no-network'}
f.worker.provider = provider
original_context = chat_module.context
def traced_context(*args, **kwargs):
    try: return original_context(*args, **kwargs)
    except Exception:
        traceback.print_exc()
        raise
chat_module.context = traced_context
f.worker.start()

with tempfile.TemporaryDirectory(prefix='assistant-save-credentials-') as folder:
    path = Path(folder)/'fixture.json'
    private(path, {'email':f.emails[voice.fixture.OTHER],'password':f.passwords[voice.fixture.OTHER],
                   'baseUrl':'http://127.0.0.1:'+str(f.server.server_port),'sessionId':session['sessionId']})
    print(json.dumps({'fixtureFile':str(path)}), flush=True)
    try:
        for line in sys.stdin:
            if line.strip() == 'stop': break
    finally:
        f.worker.stop()
        with f.store.connect() as c:
            meals = c.execute('SELECT owner_id,body FROM food_meals').fetchall()
            attempts = c.execute('SELECT count(*) FROM quick_chat_attempts WHERE response IS NOT NULL').fetchone()[0]
            jobs = c.execute('SELECT status,error FROM quick_chat_jobs').fetchall()
        private(out/'backend-final.json', {'synthetic':True,'providerCalls':len(f.calls),
            'completedAttempts':attempts,'jobs':jobs,'meals':[{'owner':owner,'body':json.loads(body)} for owner,body in meals]})
        fixture.doCleanups()
