import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import AccountRecordingArchive from '../src/components/cupcake/AccountRecordingArchive';
import LibraryWorkspace from '../src/components/cupcake/LibraryWorkspace';
import { ACCOUNT_SESSIONS } from '../src/components/cupcake/accountMode';
import { restoreSession } from '../src/components/cupcake/accountSession';
import '../src/index.css';
import '../src/components/cupcake/studio.css';
import '../src/components/cupcake/assistant-appearance.css';
import '../src/components/cupcake/accountScheme';
import '../src/components/cupcake/noir/noir-light.generated.css';
import '../src/components/cupcake/noir/noir-light.css';
if (!import.meta.env.DEV) throw Error('Local fixture only.');
const identity = { account_id: 'acc_navigation_fixture', name: 'Navigation fixture', email: 'navigation@example.invalid' };
const fixture = { requests: [] as { route: string; action: string; context: string | null }[], recordings: [] as string[], blocked: [] as string[], failDecisions: false, failAnalyses: false };
(window as unknown as { libraryNavigationFixture: typeof fixture }).libraryNavigationFixture = fixture;
const nativeFetch = window.fetch;
let failNextArtifactPage = new URLSearchParams(location.search).has('failOlderOnce');
const documents = Array.from({ length: 34 }, (_, n) => ({ id: 'fixture_' + n, title: 'Synthetic source ' + (n + 1), status: 'ready', createdAt: '2026-11-08T06:00:00Z', kind: 'note', sourceApp: 'Local fixture', text: 'Synthetic source text.' }));
const demoCall = {
  ...documents[0], id: 'fixture_phone', title: 'Synthetic phone call', kind:'conversation',
  sourceApp: 'Cupcake phone transcript', providerEndedReason: 'voicemail',
  text: 'Original synthetic text.\nAI/provider summary (interpretation, separate from original):\nSynthetic voicemail recap.',
};
const project = { id: 'fixture_project', name: 'Synthetic project', description: 'Existing project context', status: 'active' };
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.origin === location.origin) return nativeFetch(input, init);
  if (url.hostname !== 'automate.hales.ai') { fixture.blocked.push(url.href); throw Error('External networking blocked.'); }
  const body = JSON.parse(String(init?.body || '{}'));
  const route = url.pathname, action = String(body.action || route.split('/').pop());
  const context = new Headers(init?.headers).get('X-Cupcake-Account-Context');
  fixture.requests.push({ route, action, context });
  const ok = (value: object) => Response.json({ ok: true, ...value, ...(ACCOUNT_SESSIONS ? { identity } : {}) });
  if (action === 'list' && body.sourceFilter === 'phone-calls' && route === '/api/account/data' && context === identity.account_id) {
    const older = { ...demoCall, id:'fixture_older_phone', createdAt:'2026-10-01T12:00:00Z', providerEndedReason:'silence-timed-out' };
    return ok({ documents:[body.cursor ? older : demoCall], browseTotal:2, nextCursor:body.cursor ? null : 'synthetic-next' });
  }
  if (route === '/api/account/recordings/list' && ACCOUNT_SESSIONS && context === identity.account_id) return ok({ recordings: [] });
  if (route === '/api/account/session') return ok({ identity });
  if (ACCOUNT_SESSIONS ? route !== '/api/account/data' || context !== identity.account_id : route !== '/cupcake-library') throw Error('Incorrect transport or account context.');
  if (new URLSearchParams(location.search).has('callNotes')) {
    const originals = ['Cupcake phone transcript', 'Cupcake account voice'].map((sourceApp, i) => ({
      ...documents[0], id: 'doc_' + String(i + 1).repeat(32), title: 'Original fixture ' + sourceApp, kind: 'conversation', sourceApp,
    }));
    const notes = [...originals.map(o => o.id), undefined, 'https://untrusted.invalid'].map((id, i) => {
      const text = ['Bring the blue folder.', 'Take the train tomorrow.', 'An unlinked note.', 'A note without a usable source.'][i];
      return { ...documents[0], id: 'doc_' + String(i + 5).repeat(32), sourceApp: 'Cupcake call notes',
        sourceIds: id ? [id] : [], title: 'Call note · ' + text, text, tags: ['Call note'] };
    });
    if (action === 'list' && body.sourceFilter === 'artifacts') return ok({documents: notes, projects: [], browseTotal: notes.length, libraryTotal: notes.length});
    if (action === 'fetch') {
      const record = [...notes, ...originals].find(r => r.id === body.id);
      if (!record) throw Error('Unexpected fixture document ID');
      return ok({ document: record });
    }
  }
  if (action === 'list' && body.sourceFilter === 'artifacts' && new URLSearchParams(location.search).has('artifactPages')) {
    const items = Array.from({ length: 502 }, (_, i) => ({
      ...documents[0], id: 'paged_' + i, title: 'Synthetic paged item ' + i,
      createdAt: new Date(Date.UTC(2026, 10, 27) - i * 60000).toISOString(),
      project: i >= 500 ? project.name : '',
    }));
    if (body.cursor && failNextArtifactPage) {
      failNextArtifactPage = false;
      return Response.json({ok: false, error: 'temporarily_unavailable'}, {status: 503});
    }
    if (body.cursor && body.cursor !== 'synthetic-older-artifacts') throw Error('Wrong source cursor');
    return ok({ documents: body.cursor ? items.slice(500) : items.slice(0, 500), projects: [project],
      browseTotal: items.length, libraryTotal: items.length + 1, hasMore: !body.cursor,
      nextCursor: body.cursor ? null : 'synthetic-older-artifacts' });
  }
  if (action === 'list') return ok(body.sourceFilter === 'channel-messages'
    ? { documents: [{ ...documents[0], id: 'fixture_message', speakerRole: 'assistant', sourceApp: 'Telegram', excerpt: 'Synthetic captured message.' }], browseTotal: 1, nextCursor: null }
    : { documents, projects: [project], browseTotal: 34, libraryTotal: 35, hasMore: false });
  if (action === 'fetch' && body.id === demoCall.id) return ok({ document:demoCall });
  if (action === 'fetch') return ok({ document: documents.find(d => d.id === body.id) || documents[0] });
  if (action === 'search') return ok({ results: [{ ...documents[0], documentId: documents[0].id, text: 'Synthetic search result.' }] });
  if (action === 'analysis_list' && fixture.failAnalyses) throw Error('Synthetic saved-analysis read failed.');
  if (action === 'analysis_list' && ACCOUNT_SESSIONS && 'mode' in body) throw Error('Account analysis reads reject extra mode fields.');
  if (action === 'analysis_get') { if (ACCOUNT_SESSIONS && 'mode' in body) throw Error('Account analysis reads reject extra mode fields.'); return ok({analysis:{id:'fixture_closeout',date:'2026-11-07',mode:'closeout',reply:'Synthetic retained closeout evidence.',model:'Synthetic',sources:[{documentId:'fixture_0',title:'Synthetic original'}]}}); }
  if (action === 'analysis_list' && ACCOUNT_SESSIONS) return ok({analyses:[{id:'fixture_closeout',date:'2026-11-07',mode:'closeout',reply:'Synthetic retained closeout evidence.',model:'Synthetic',sources:[{documentId:'fixture_0',title:'Synthetic original'}]},{id:'fixture_analysis',reply:'Synthetic saved analysis.',message:'Existing thinking',sources:[]}]});
  if (action === 'analysis_list') return ok({ analyses: [{ id: 'fixture_analysis', reply: 'Synthetic saved analysis.', message: 'Existing thinking', sources: [] }] });
  if (action === 'connector_list') return ok({ connectors: [] });
  if (action === 'closeout_preview') return ok({ candidates: [], date: '2026-11-07' });
  if (action === 'decision_list' && fixture.failDecisions) throw Error('Synthetic saved-decision read failed.');
  if (action === 'decision_list') return ok({ decisions: ACCOUNT_SESSIONS ? [{id:'fixture_decision',text:'Synthetic retained decision.',type:'decision',status:'open'}] : [] });
  if (action === 'receipt_list') return ok({ receipts: [] });
  if (action === 'bank_purchase_list') return ok({ purchases: [], hasMore: false, nextCursor: null });
  if (action === 'ask_jobs') return ok({ jobs: [] });
  fixture.blocked.push(action); throw Error('Mutation/provider action blocked: ' + action);
};
async function mount() {
  if (ACCOUNT_SESSIONS) await restoreSession();
  const params = new URLSearchParams(location.search), appearance = params.get('theme') === 'rose' ? 'rose' : 'caribbean';
  // ?archived passes two fictional archived Talk conversations, as CupcakeStudio does from device storage.
  const archivedFixture = [
    { id: 'talk-archived-one', title: 'Synthetic archived talk', startedAt: '2026-11-06T15:00:00Z', endedAt: '2026-11-06T15:02:00Z', archived: true, lines: [{ role: 'You' as const, text: 'Synthetic archived line.' }] },
    { id: 'talk-archived-two', title: 'Synthetic archived library talk', startedAt: '2026-11-05T15:00:00Z', endedAt: '2026-11-05T15:02:00Z', archived: true, lines: [], documentId: 'fixture_1' },
  ];
  function WithArchive() {
    const [talks, setTalks] = useState(archivedFixture);
    return <LibraryWorkspace active onOpenRecording={id => fixture.recordings.push(id)} onWork={() => {}} archivedTalks={talks} onRestoreTalk={talk => setTalks(current => current.filter(row => row.id !== talk.id))} />;
  }
  const savedAudio = ACCOUNT_SESSIONS ? <AccountRecordingArchive active version={0} requested={null} /> : undefined;
  const workspace = params.has('archived') ? <WithArchive /> : <LibraryWorkspace active savedAudio={savedAudio} onOpenRecording={id => fixture.recordings.push(id)} onWork={() => {}} />;
  createRoot(document.getElementById('root')!).render(<div className="cc-app" data-appearance={appearance}><main className="cc-shell"><section className="cc-studio">{workspace}{params.has('two') && <LibraryWorkspace active onOpenRecording={() => {}} onWork={() => {}} />}</section></main></div>);
}
void mount();
