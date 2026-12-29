import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, FolderKanban, Import, Layers, Loader2, Plus, RefreshCw, Search, Send, Sparkles, X } from 'lucide-react';
import ConnectionCheck from './ConnectionCheck';
import StrategyRequests from './StrategyRequests';
import PlanningWorkspace from './PlanningWorkspace';
import ReceiptWorkspace from './ReceiptWorkspace';
import PhoneCallArchive from './PhoneCallArchive';
import ConversationPanel, { AnalysisCard } from './ConversationPanel';
import VoiceUpdatesCard from './VoiceUpdatesCard';
import { memberReviewPolicy, readVoicePostCall } from './accountVoicePostCall';
import { openPhoneResult } from './phoneCallHistory';
import LibraryFinder from './LibraryFinder';
import type { SavedTalk } from './voiceHistory';
import { isCallNote, libraryRequest, parseConversationImport, uploadLabel, type Analysis, type Conversation, type ImportCandidate, type Project, type Source } from './library';
import './library-layout.css';
import './noir/assistant/noir-library.css';
import { ACCOUNT_SESSIONS } from './accountMode';

type SearchResult = Source & { id: string; documentId: string; title: string; text: string; project?: string; kind?: string };
type Connector = { id: string; name: string; createdAt?: string; expiresAt?: string | number; allowedProjects?: string[]; revoked?: boolean; lastUsedAt?: string };
type Answer = { reply: string; model: string; sources: Source[]; analysisId: string; createdAt?: string };
const legacyTabs = ['All context', 'Channel messages', 'Projects', 'Review your day', 'Receipts', 'Saved thinking', 'Connections'] as const;
const accountTabs = ['All Content', 'Review My Day', 'Receipts', 'Messages', 'Phone calls', 'Saved audio'] as const;
const tabs = (ACCOUNT_SESSIONS ? accountTabs : legacyTabs) as readonly View[];
type View = typeof legacyTabs[number] | typeof accountTabs[number];
const viewKeys: Record<View, string> = {
  'All context': 'context',
  'All Content': 'context',
  'Channel messages': 'messages',
  'Messages': 'messages',
  'Projects': 'projects',
  'Review your day': 'planning',
  'Review My Day': 'planning',
  'Receipts': 'receipts',
  'Phone calls': 'calls',
  'Saved audio': 'audio',
  'Saved thinking': 'thinking',
  'Connections': 'connections',
};
const defaultView: View = ACCOUNT_SESSIONS ? 'All Content' : 'All context';
function initialView(): View {
  const key = new URLSearchParams(location.search).get('view');
  if (ACCOUNT_SESSIONS && key === 'projects') return 'Messages';
  return tabs.find(t => viewKeys[t] === key) || defaultView;
}
const isAllView = (v: View) => v === 'All context' || v === 'All Content';
const isChannelView = (v: View) => v === 'Channel messages' || v === 'Messages';
const isReviewView = (v: View) => v === 'Review your day' || v === 'Review My Day';

/** Exported for Settings in the account app so Saved Thinking stays accessible without cluttering Library. */
export function SavedThinkingSection() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<Analysis[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const d = await libraryRequest<{ analyses: Analysis[] }>({ action: 'analysis_list' });
      if (mounted.current) { setSaved(d.analyses || []); setLoaded(true); }
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const details = rootRef.current?.closest('details');
    if (!details) { if (!loaded && !loading) void load(); return; }
    const onToggle = () => { if (details.open && !loaded && !loading) void load(); };
    if (details.open && !loaded && !loading) void load();
    details.addEventListener('toggle', onToggle);
    return () => details.removeEventListener('toggle', onToggle);
  }, [load, loaded, loading]);
  return <div ref={rootRef} className="cc-saved-thinking-settings">
    <div className="cc-heading-row"><p className="cc-muted cc-small">Strategic answers stay here with their question, model, and source references.</p><button type="button" className="cc-text-button cc-saved-thinking-refresh" disabled={loading} onClick={() => void load()}><RefreshCw size={14} className={loading ? 'cc-spin' : ''} aria-hidden="true"/>{loading ? 'Loading…' : 'Refresh'}</button></div>
    {error && <p role="alert" className="cc-error">{error}</p>}
    {loading && !loaded ? <p className="cc-muted cc-small" role="status">Loading saved thinking…</p>
      : saved.length ? saved.map((a, i) => <AnalysisCard key={a.id || i} analysis={a} />)
      : <p className="cc-muted cc-small">No saved analyses in this account yet.</p>}
  </div>;
}
const statusName = (s: string) => s === 'ready' ? 'Ready' : s === 'transcribed' ? 'Transcript saved' : s === 'stored' ? 'Original saved' : s === 'failed' ? 'Needs attention' : s === 'uploading' ? 'Uploading' : 'Processing';
function clipText(value: string, max: number) {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
function groupSearchHits(items: SearchResult[]) {
  const groups: { documentId: string; title: string; sourceApp?: string; kind?: string; project?: string; excerpts: string[] }[] = [];
  const byDocument = new Map<string, (typeof groups)[number]>();
  for (const item of items) {
    const documentId = item.documentId || item.id;
    const existing = byDocument.get(documentId);
    if (existing) { existing.excerpts.push(item.text); continue; }
    const group = { documentId, title: item.title, sourceApp: item.sourceApp, kind: item.kind, project: item.project, excerpts: [item.text] };
    byDocument.set(documentId, group);
    groups.push(group);
  }
  return groups;
}

export default function LibraryWorkspace({ active, onOpenRecording, onWork, archivedTalks, onRestoreTalk, savedAudio }: {
  active: boolean; onOpenRecording: (id: string) => void; onWork: (busy: boolean) => void;
  /** Talk conversations archived on this device (Assistant → Talk history), so Library can reach them too. */
  archivedTalks?: SavedTalk[]; onRestoreTalk?: (talk: SavedTalk) => void;
  savedAudio?: ReactNode;
}) {
  const initialDocument=useRef(new URLSearchParams(location.search).get('document'));const initialAnalysis=useRef(new URLSearchParams(location.search).get('analysis'));const [openedAnalysis,setOpenedAnalysis]=useState<Analysis|null>(null);
  const [featureBusy,setFeatureBusy]=useState(false);
  const [counts, setCounts] = useState({browseTotal: 0, libraryTotal: 0});
  const [artifactCursor, setArtifactCursor] = useState<string | null>(null);
  const [readingOlder, setReadingOlder] = useState(false);
  const artifactRead = useRef<symbol | null>(null);
  const olderRequest = useRef(false);
  const appendedArtifacts = useRef(false);
  const [channelMessages,setChannelMessages]=useState<Conversation[]>([]);
  const [channelTotal,setChannelTotal]=useState(0);const [channelLoading,setChannelLoading]=useState(false);
  const [channelCursor,setChannelCursor]=useState<string|null>(null);const channelGeneration=useRef(0);const channelFlight=useRef(false);const channelNext=useRef<string|null>(null);
  const refreshChannels=useCallback(async(append=false)=>{
    const cursor=channelNext.current;
    if(append&&(!cursor||channelFlight.current))return;
    const generation=++channelGeneration.current;channelFlight.current=true;setChannelLoading(true);setError('');
    if(!append){setChannelMessages([]);setChannelCursor(null);channelNext.current=null;}
    try{const d=await libraryRequest<{documents:Conversation[];browseTotal:number;nextCursor?:string|null}>({action:'list',sourceFilter:'channel-messages',...(append?{cursor}:{})});
      if(generation!==channelGeneration.current)return;
      setChannelMessages(current=>append?Array.from(new Map([...current,...d.documents].map(item=>[item.id,item])).values()):d.documents);setChannelTotal(d.browseTotal);channelNext.current=d.nextCursor||null;setChannelCursor(channelNext.current);
    }catch(e){if(generation===channelGeneration.current)setError((e as Error).message);}finally{if(generation===channelGeneration.current){channelFlight.current=false;setChannelLoading(false);}}
  },[]);


  const [view, setView] = useState<View>(initialView); const [documents, setDocuments] = useState<Conversation[] | null>(null); const [libraryFailed, setLibraryFailed] = useState(false); const [projects, setProjects] = useState<Project[]>([]);
  const tabId = useId();
  const [focusedView, setFocusedView] = useState<View>(initialView);
  const [tabOverflow, setTabOverflow] = useState({ before: false, after: false });
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [loading, setLoading] = useState(false); const [mutating, setMutating] = useState(false);
  const [query, setQuery] = useState(''); const [filter, setFilter] = useState(''); const [recordLimit, setRecordLimit] = useState(30); const [results, setResults] = useState<SearchResult[] | null>(null); const [searching, setSearching] = useState(false);
  // Account sign-in also searches receipts, bank purchases and phone calls (LibraryFinder), which the source search does not hold.
  const [searchedTerm, setSearchedTerm] = useState<string | null>(null); const [extraMatches, setExtraMatches] = useState<number | null>(null); const [sourceSearchFailed, setSourceSearchFailed] = useState(false); const searchId = useRef(0); const tabListRef = useRef<HTMLDivElement>(null);
  const pendingRequest=useRef<{signature:string;id:string}|null>(null);
  const [question, setQuestion] = useState(''); const [asking, setAsking] = useState(false); const [answers, setAnswers] = useState<Analysis[]>([]); const [saved, setSaved] = useState<Analysis[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null); const [detailAsking, setDetailAsking] = useState(false); const [detailError, setDetailError] = useState('');
  const [importing, setImporting] = useState(false); const [candidates, setCandidates] = useState<ImportCandidate[]>([]); const [candidate, setCandidate] = useState(0); const [importTitle, setImportTitle] = useState(''); const [importText, setImportText] = useState(''); const [importApp, setImportApp] = useState('Other'); const [importProject, setImportProject] = useState(''); const [importTags, setImportTags] = useState('');
  const [projectForm, setProjectForm] = useState(false); const [projectId,setProjectId]=useState<string|undefined>(); const [projectName, setProjectName] = useState(''); const [projectDescription, setProjectDescription] = useState(''); const [projectStatus, setProjectStatus] = useState('idea'); const [projectUrl, setProjectUrl] = useState(''); const [projectTags, setProjectTags] = useState<string[]>([]);
  const [connectors, setConnectors] = useState<Connector[]>([]); const [connectorName, setConnectorName] = useState(''); const [connectorScope, setConnectorScope] = useState<'all' | 'selected'>('all'); const [connectorProjects, setConnectorProjects] = useState<string[]>([]); const [oneTimeToken, setOneTimeToken] = useState(''); const [copied, setCopied] = useState(false);
  useEffect(() => { onWork(asking || detailAsking || mutating || featureBusy); }, [asking, detailAsking, mutating, featureBusy, onWork]);
  const readArtifacts = useCallback(async (kind: 'refresh' | 'quiet' | 'older', cursor?: string) => {
    if (kind !== 'refresh' && olderRequest.current) return;
    const request = Symbol();
    artifactRead.current = request;
    olderRequest.current = kind === 'older';
    setReadingOlder(olderRequest.current);
    if (kind === 'refresh') setLoading(true);
    try {
      const page = await libraryRequest<{
        documents: Conversation[]; projects: Project[]; browseTotal: number; libraryTotal: number; nextCursor?: string | null;
      }>({ action: 'list', sourceFilter: 'artifacts', ...(cursor ? {cursor} : {}) });
      if (request !== artifactRead.current) return;
      const rows = page.documents;
      const keepOlder = kind === 'quiet' && appendedArtifacts.current && !!page.nextCursor && rows.length > 0;
      setDocuments(current => {
        if (kind === 'older') return Array.from(new Map([...(current || []), ...rows].map(row => [row.id, row])).values());
        if (!keepOlder) return rows;
        // A new first page may have pushed its oldest entries onto page two.
        const boundary = rows[rows.length - 1];
        return [...rows, ...(current || []).filter(row => row.createdAt < boundary.createdAt || (row.createdAt === boundary.createdAt && row.id < boundary.id))];
      });
      if (!keepOlder) {
        setArtifactCursor(page.nextCursor || null);
        appendedArtifacts.current = kind === 'older';
      }
      setCounts({browseTotal: page.browseTotal ?? rows.length, libraryTotal: page.libraryTotal ?? rows.length});
      setProjects(page.projects || []);
      setLibraryFailed(false);
      if (kind !== 'quiet') setError('');
    } catch (error) {
      if (request === artifactRead.current && kind !== 'quiet') {
        setError((error as Error).message);
        if (kind === 'refresh') setLibraryFailed(true);
      }
    } finally {
      if (request === artifactRead.current) {
        olderRequest.current = false;
        setReadingOlder(false);
        setLoading(false);
      }
    }
  }, []);
  const refresh = useCallback((quiet = false) => readArtifacts(quiet ? 'quiet' : 'refresh'), [readArtifacts]);
  useEffect(() => {
    if (active) void refresh();
    return () => { artifactRead.current = null; olderRequest.current = false; };
  }, [active, refresh]);
  useEffect(()=>{if(!active||!initialAnalysis.current)return;const id=initialAnalysis.current;initialAnalysis.current=null;void libraryRequest<{analysis:Analysis}>({action:'analysis_get',id}).then(d=>setOpenedAnalysis(d.analysis)).catch(e=>setError(e.message));},[active]);
  useEffect(()=>{if(!active||!initialDocument.current)return;const id=initialDocument.current;initialDocument.current=null;if(id.startsWith('rec_')&&!ACCOUNT_SESSIONS){onOpenRecording(id.slice(4));return;}void libraryRequest<{document:Conversation}>({action:'fetch',id}).then(d=>setSelected(d.document)).catch(e=>setError(e.message));},[active,onOpenRecording]);
  useEffect(() => { if (!active || !documents?.some(d => !['ready', 'failed', 'stored', 'transcribed'].includes(d.status))) return; const timer = setInterval(() => void refresh(true), 8000); return () => clearInterval(timer); }, [active, documents, refresh]);
  useEffect(() => {
    if (!active){channelGeneration.current++;channelFlight.current=false;setChannelLoading(false);return;}
    if (isChannelView(view)) void refreshChannels();
    else {channelGeneration.current++;channelFlight.current=false;setChannelLoading(false);}
    if (view === 'Saved thinking') void libraryRequest<{ analyses: Analysis[] }>({ action: 'analysis_list' }).then(d => setSaved(d.analyses || [])).catch(e => setError(e.message));
    if (view === 'Connections' && !ACCOUNT_SESSIONS) void libraryRequest<{ connectors: Connector[] }>({ action: 'connector_list' }).then(d => setConnectors(d.connectors || [])).catch(e => setError(e.message));
  }, [view, active, refreshChannels]);
  useEffect(() => {
    setFocusedView(view);
    const selected = tabListRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    selected?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [view]);
  useEffect(() => {
    const list = tabListRef.current;
    if (!list) return;
    const measure = () => {
      const before = list.scrollLeft > 1;
      const after = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
      setTabOverflow(current => current.before === before && current.after === after ? current : { before, after });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.querySelectorAll('button').forEach(button => observer.observe(button));
    list.addEventListener('scroll', measure, { passive: true });
    return () => { observer.disconnect(); list.removeEventListener('scroll', measure); };
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const restore = () => {
      if (history.state?.fromCupcakeMenu) {
        setSelected(null);
        setOpenedAnalysis(null);
      }
      const next = initialView();
      setView(next);
      setFocusedView(next);
    };
    if (new URLSearchParams(location.search).get('tab') === 'library') restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [active]);
  function selectView(next: View) {
    setView(next); setFocusedView(next); setError('');
    const url = new URL(location.href); url.searchParams.set('tab', 'library'); url.searchParams.set('view', viewKeys[next]);
    const state = history.state && typeof history.state === 'object' ? history.state : {};
    if (next !== 'Phone calls') { url.searchParams.delete('callFilter'); url.searchParams.delete('call'); }
    if (next !== 'Receipts') for (const key of ['receipt','transaction','receiptTab']) url.searchParams.delete(key);
    if (url.href !== location.href) {
      history.replaceState({ ...state, scroll: window.scrollY }, '');
      history.pushState({ scroll: 0 }, '', url);
    }
  }
  function moveTabFocus(event: React.KeyboardEvent<HTMLButtonElement>, current: View) {
    const index = tabs.indexOf(current);
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : event.key === 'ArrowRight' ? (index + 1) % tabs.length
      : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : null;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = tabs[nextIndex]; setFocusedView(next);
    const button = tabListRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex];
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  function scrollTabs(direction: number) {
    const list = tabListRef.current;
    if (list) list.scrollBy({ left: direction * list.clientWidth * 0.75 });
  }
  function clearSearch() { setResults(null); setSearchedTerm(null); setExtraMatches(null); setSourceSearchFailed(false); }
  async function search(e: React.FormEvent) {
    e.preventDefault(); const generation = ++searchId.current; if (!query.trim()) { clearSearch(); return; } setSearching(true); setError('');
    if (ACCOUNT_SESSIONS && searchedTerm !== query.trim()) { setExtraMatches(null); setSearchedTerm(query.trim()); }
    setSourceSearchFailed(false);
    try { const d = await libraryRequest<{ results: SearchResult[] }>({ action: 'search', query: query.trim(), project: filter || undefined, limit: 20 }); if (generation === searchId.current) setResults(d.results || []); }
    catch (e) { if (generation === searchId.current) { setError((e as Error).message); if (ACCOUNT_SESSIONS) { setResults([]); setSourceSearchFailed(true); } } } finally { if (generation === searchId.current) setSearching(false); }
  }
  async function openDocument(id: string) {
    if (id.startsWith('rec_') && !ACCOUNT_SESSIONS) { onOpenRecording(id.slice(4)); return; }
    setLoading(true); setError(''); setDetailError('');
    try { const d = await libraryRequest<{ document: Conversation }>({ action: 'fetch', id }); setSelected(d.document); } catch (e) { if (selected && isCallNote(selected)) setDetailError((e as Error).message); else setError((e as Error).message); } finally { setLoading(false); }
  }
  async function askLibrary() {
    const message = question.trim(); if (ACCOUNT_SESSIONS || !message || asking) return; setAsking(true); setError(''); const isTriage = view === 'Projects';
    try {
      const signature=JSON.stringify([isTriage,filter,message]);
      if(pendingRequest.current?.signature!==signature)pendingRequest.current={signature,id:crypto.randomUUID()};
      await libraryRequest({ action:'ask_start', requestId:pendingRequest.current.id, mode:isTriage?'triage':'ask', message, project:filter||undefined });
      pendingRequest.current=null;
      setQuestion(''); setNotice('Your question is saved and being prepared. Open its answer below when ready.');
      window.dispatchEvent(new Event('cupcake-strategy-started'));
    } catch (e) { setError((e as Error).message); } finally { setAsking(false); }
  }
  async function askDocument(message: string) {
    if (ACCOUNT_SESSIONS || !selected || detailAsking) return; const id = selected.id; setDetailAsking(true); setDetailError('');
    try { const d = await libraryRequest<Answer>({ action: 'ask', message, documentIds: [id] }); setSelected(current => current?.id === id ? { ...current, analyses: [...(current.analyses || []), { ...d, id: d.analysisId, message, createdAt: d.createdAt || new Date().toISOString() }] } : current); }
    catch (e) { setDetailError((e as Error).message); throw e; } finally { setDetailAsking(false); }
  }
  function pickCandidate(index: number, items = candidates) { const item = items[index]; if (!item) return; setCandidate(index); setImportTitle(item.title); setImportText(item.text); setImportApp(item.sourceApp); }
  async function readImport(file?: File) {
    if (!file) return; setError('');
    if (file.size > 20000000) { setError('Choose an export smaller than 20 MB, or paste just the conversation you want.'); return; }
    try { const items = parseConversationImport(await file.text(), file.name); if (!items.length) throw new Error('I could not find conversation text in that JSON. Export Markdown/text, or paste the selected conversation below.'); setCandidates(items); pickCandidate(0, items); }
    catch (e) { setError((e as Error).message); }
  }
  async function saveImport() {
    if (ACCOUNT_SESSIONS || mutating || !importText.trim() || !importTitle.trim()) return;
    if (new Blob([importText]).size > 2000000) { setError('This conversation is over 2 MB. Import a smaller selected section.'); return; }
    setMutating(true); setError('');
    try { const d = await libraryRequest<{ document: Conversation; duplicate: boolean }>({ action: 'import', title: importTitle.trim(), text: importText, sourceApp: importApp, kind: 'conversation', project: importProject.trim(), tags: importTags.split(',').map(t => t.trim()).filter(Boolean) }); setNotice(d.duplicate ? 'Already in your library. Cupcake kept the existing copy.' : 'Selected conversation saved to your private library.'); setImporting(false); setImportText(''); setCandidates([]); await refresh(); }
    catch (e) { setError((e as Error).message); } finally { setMutating(false); }
  }
  async function saveProject() {
    if (ACCOUNT_SESSIONS || !projectName.trim() || mutating) return; setMutating(true); setError('');
    try { await libraryRequest({ action: 'project_save', id: projectId, name: projectName, description: projectDescription, status: projectStatus, sourceUrl: projectUrl, tags: projectTags }); setProjectForm(false); setProjectId(undefined); setProjectName(''); setProjectDescription(''); setProjectUrl(''); setProjectTags([]); setNotice(projectId ? 'Project updated. Existing topics were kept.' : 'Project added. Cupcake can now compare new ideas with it.'); await refresh(); }
    catch (e) { setError((e as Error).message); } finally { setMutating(false); }
  }
  async function createConnector() {
    const allowedProjects = connectorScope === 'all' ? [] : connectorProjects;
    if (ACCOUNT_SESSIONS || !connectorName.trim() || mutating) return;
    if (connectorScope === 'selected' && !allowedProjects.length) { setError('Select at least one project for this connection.'); return; }
    setMutating(true); setError(''); setOneTimeToken(''); setCopied(false);
    try { const d = await libraryRequest<{ token: string }>({ action: 'connector_create', name: connectorName.trim(), allowedProjects, days: 90 }); setOneTimeToken(d.token); setConnectorName(''); const list = await libraryRequest<{ connectors: Connector[] }>({ action: 'connector_list' }); setConnectors(list.connectors || []); }
    catch (e) { setError((e as Error).message); } finally { setMutating(false); }
  }
  async function revokeConnector(id: string) {
    if (ACCOUNT_SESSIONS) return;
    setMutating(true); setError(''); try { await libraryRequest({ action: 'connector_revoke', id }); const d = await libraryRequest<{ connectors: Connector[] }>({ action: 'connector_list' }); setConnectors(d.connectors || []); setNotice('Connection access revoked.'); } catch (e) { setError((e as Error).message); } finally { setMutating(false); }
  }
  const contextNames=Array.from(new Set([...projects.map(p=>p.name),...(documents||[]).map(d=>d.project||'')])).filter(Boolean).sort();
  const visible = (documents || []).filter(d => !filter || d.project === filter);
  const orderedRecords = [...visible].sort((a, b) => (a.status === 'failed' ? 0 : 1) - (b.status === 'failed' ? 0 : 1));
  const shownRecords = orderedRecords.slice(0, recordLimit);
  const hasCachedRows = shownRecords.length < orderedRecords.length;
  const displayedTotal = filter ? orderedRecords.length : counts.browseTotal;
  function showMoreArtifacts() {
    if (!hasCachedRows && artifactCursor) void readArtifacts('older', artifactCursor);
    setRecordLimit(count => count + 30);
  }
  const searchGroups = useMemo(() => results ? groupSearchHits(results) : [], [results]);
  const searchDocumentIds = useMemo(() => searchGroups.map(group => group.documentId), [searchGroups]);
  // Receipts, purchases and calls carry no project, so they are listed only when no project filter is set.
  const finderOn = ACCOUNT_SESSIONS && !filter;
  const askDetails = <details className="cc-library-ask"><summary>{view === 'Projects' ? 'Compare an idea' : 'Ask across my Library'}</summary>{ACCOUNT_SESSIONS ? <p className="cc-muted cc-small">Library questions and idea comparisons are not available for account sign-in yet. You can search saved sources, open their downloads, or use Assistant → Text for a conversation.</p> : <section className="cc-strategy-box"><span className="cc-eyebrow"><Sparkles size={14} />{view === 'Projects' ? 'TRIAGE THE NEXT IDEA' : 'ASK ACROSS YOUR LIBRARY'}</span><h3>{view === 'Projects' ? 'Before you build it again.' : 'Connect the dots.'}</h3><p className="cc-muted">{view === 'Projects' ? 'Compare an idea with what already exists. Find overlap, blockers, and the smallest useful next step.' : 'Ask about patterns, decisions, promises, or conflicting advice across your selected context.'}</p><form className="cc-ask" onSubmit={e => { e.preventDefault(); void askLibrary(); }}><textarea aria-label={view === 'Projects' ? 'Idea to compare with projects' : 'Question across your library'} value={question} onChange={e => setQuestion(e.target.value)} rows={3} maxLength={4000} disabled={asking} placeholder={view === 'Projects' ? 'I want to build… What do I already have, and should I extend, combine, or start fresh?' : 'What have I committed to, where am I duplicating effort, and what deserves my attention?'} /><button className="cc-primary" aria-label={view === 'Projects' ? 'Triage idea' : 'Ask across library'} disabled={asking || !question.trim()}>{asking ? <Loader2 className="cc-spin" size={18} /> : <Send size={18} />}</button></form>{asking && <p role="status" className="cc-thinking"><Loader2 className="cc-spin" size={17} />Searching your context and weighing the options…</p>}<StrategyRequests active={active} onAnswer={answer=>{setAnswers(current=>[answer,...current.filter(a=>a.id!==answer.id)]);setNotice('Saved answer opened below.');}}/>{answers.map((a, i) => <AnalysisCard analysis={a} key={a.id || i} />)}</section>}</details>;
  const postCall = ACCOUNT_SESSIONS ? readVoicePostCall(selected?.voice?.postCall) : undefined;
  const selectedTranscript = selected
    ? (selected.transcript || ((selected.status === 'transcribed' || selected.status === 'ready') && (selected.kind === 'recording' || /^(?:rec_)?[a-f0-9]{32}$/.test(selected.id) || selected.sourceApp === 'Cupcake voice' || selected.sourceApp === 'Cupcake phone transcript') ? selected.text : '') || '').trim()
    : '';
  return <div className="cc-library-workspace">
    <div className="cc-heading-row">
      {ACCOUNT_SESSIONS ? <h2>Library</h2> : isAllView(view) && <div><span className="cc-eyebrow">YOUR PRIVATE LIBRARY</span><h2>One library.<br /><em>More perspective.</em></h2></div>}
      {(!ACCOUNT_SESSIONS || isAllView(view)) && <button className="cc-secondary" aria-label="Refresh library" disabled={loading} onClick={() => void refresh()}><RefreshCw className={loading ? 'cc-spin' : ''} size={18} /></button>}
    </div>
    {!ACCOUNT_SESSIONS && isAllView(view) && <p className="cc-muted">Conversations, receipts, and saved audio in one searchable place.</p>}
    <div className="cc-library-view-navigation">
      <div className="cc-library-tabs" data-more-before={tabOverflow.before || undefined} data-more-after={tabOverflow.after || undefined} id={`${tabId}-views`} role="tablist" aria-label="Library views" aria-describedby={`${tabId}-keys`} ref={tabListRef}>{tabs.map(t => <button key={t} id={`${tabId}-tab-${viewKeys[t]}`} role="tab" type="button" tabIndex={focusedView === t ? 0 : -1} aria-controls={`${tabId}-panel-${viewKeys[t]}`} disabled={featureBusy||asking||detailAsking||mutating} aria-selected={view === t} onFocus={() => setFocusedView(t)} onKeyDown={event => moveTabFocus(event, t)} onClick={() => selectView(t)}>{t}</button>)}</div>
      <span id={`${tabId}-keys`} className="cc-library-key-help">Use Left and Right arrow keys, Home or End to move between views. Press Enter or Space to open a view.</span>
      {!ACCOUNT_SESSIONS && (tabOverflow.before || tabOverflow.after) && <div className="cc-library-view-overflow"><span>{tabs.length} views · swipe or use the arrows</span><div><button type="button" aria-label="Earlier Library views" aria-controls={`${tabId}-views`} disabled={!tabOverflow.before} onClick={() => scrollTabs(-1)}><ChevronLeft size={18} /></button><button type="button" aria-label="More Library views" aria-controls={`${tabId}-views`} disabled={!tabOverflow.after} onClick={() => scrollTabs(1)}><ChevronRight size={18} /></button></div></div>}
    </div>
    {error && <div role="alert" className="cc-error">{error}<button onClick={() => setError('')} aria-label="Dismiss library error">×</button></div>}
    {notice && <div className="cc-notice" role="status"><Check size={18} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss confirmation"><X size={16} /></button></div>}
    <div role="tabpanel" id={`${tabId}-panel-${viewKeys[view]}`} aria-labelledby={`${tabId}-tab-${viewKeys[view]}`} tabIndex={0} className="cc-library-view-panel">
    {isAllView(view) && <form className="cc-library-search" onSubmit={e => void search(e)}><Search size={18} /><input aria-label="Search library" value={query} onChange={e => setQuery(e.target.value)} placeholder={ACCOUNT_SESSIONS ? 'Search stores, receipts, calls, phrases…' : 'Search phrases, decisions…'} /><button className="cc-secondary" disabled={searching}>{searching ? <Loader2 className="cc-spin" size={16} /> : 'Search'}</button></form>}
    {(isAllView(view) || view === 'Projects') && <>
      {(!ACCOUNT_SESSIONS || contextNames.length > 0) && <div className="cc-library-tools"><label className="cc-filter">Context<select value={filter} onChange={e => { setFilter(e.target.value); clearSearch(); setRecordLimit(30); }}><option value="">All projects</option>{contextNames.map(name => <option value={name} key={name}>{name}</option>)}</select></label>{!ACCOUNT_SESSIONS && <button className="cc-secondary" onClick={() => { setImporting(v => !v); setNotice(''); }}><Import size={17} />Bring a conversation</button>}</div>}
      {importing && !ACCOUNT_SESSIONS && <section className="cc-card cc-import-card"><div className="cc-heading-row"><h3>Bring only what you choose</h3><button className="cc-text-button" aria-label="Close import" onClick={() => setImporting(false)}><X size={18} /></button></div><p className="cc-muted">Choose a text, Markdown, or conversation JSON export. An archive opens a selection list; only the conversation shown below will be imported.</p><label className="cc-secondary cc-file"><Import size={16} />Choose export<input type="file" accept=".txt,.md,.markdown,.json,text/plain,application/json" onChange={e => { void readImport(e.target.files?.[0]); e.target.value = ''; }} /></label>{candidates.length > 1 && <label className="cc-label">Choose one conversation<select value={candidate} onChange={e => pickCandidate(Number(e.target.value))}>{candidates.map((c, i) => <option key={i} value={i}>{c.title}</option>)}</select></label>}<label className="cc-label">Title<input value={importTitle} maxLength={200} onChange={e => setImportTitle(e.target.value)} placeholder="The conversation I want to keep" /></label><div className="cc-two-fields"><label className="cc-label">From<select value={importApp} onChange={e => setImportApp(e.target.value)}>{['ChatGPT', 'Claude', 'Grok', 'Cursor', 'Other'].map(x => <option key={x}>{x}</option>)}</select></label><label className="cc-label">Project (optional)<input list="cc-project-names" value={importProject} onChange={e => setImportProject(e.target.value)} maxLength={120} placeholder="Personal, an idea, a project…" /></label></div><label className="cc-label">Topics, separated by commas<input value={importTags} onChange={e => setImportTags(e.target.value)} maxLength={400} placeholder="strategy, follow-up, product" /></label><label className="cc-label">Review the text before importing<textarea value={importText} onChange={e => setImportText(e.target.value)} rows={7} placeholder="Or paste one selected conversation here…" /></label><p className="cc-muted cc-small">Save only material you can use in your personal library. Saving stores it privately; asking a question sends relevant excerpts to the configured AI provider.</p><button className="cc-primary" disabled={mutating || !importTitle.trim() || !importText.trim()} onClick={() => void saveImport()}>{mutating ? <Loader2 className="cc-spin" size={17} /> : <Plus size={17} />}Import this conversation</button></section>}
    </>}
    {isAllView(view) && <>
      {results !== null ? <>
        <div className="cc-heading-row"><h3 aria-live="polite">{!finderOn ? `${results.length} ${results.length === 1 ? 'match' : 'matches'} in ${searchGroups.length} ${searchGroups.length === 1 ? 'source' : 'sources'}` : extraMatches === null ? 'Searching receipts, purchases and calls…' : `${searchGroups.length + extraMatches} ${searchGroups.length + extraMatches === 1 ? 'match' : 'matches'}`}</h3><button className="cc-text-button" onClick={() => { searchId.current++; setSearching(false); clearSearch(); setQuery(''); }}>Clear search</button></div>
        {sourceSearchFailed && <p className="cc-muted cc-small">Saved sources could not be searched this time. Receipts, purchases and calls are still searched below.</p>}
        {searchGroups.map(group => <button className="cc-search-result" key={group.documentId} onClick={() => void openDocument(group.documentId)}><span className="cc-kind">{group.sourceApp || group.kind || 'Conversation'}{group.project ? ` · ${group.project}` : ''}</span><strong>{group.title}</strong><p>{clipText(group.excerpts[0] || '', 180)}</p><span className="cc-muted cc-small">{group.excerpts.length} {group.excerpts.length === 1 ? 'match' : 'matches'} found</span><span className="cc-text-button">Open source <ArrowUpRight size={15} /></span></button>)}
        {!results.length && (!finderOn || extraMatches === 0) && <p className="cc-muted">{finderOn ? 'Try a store name, a distinctive phrase or a broader project name.' : 'Try a distinctive phrase or a broader project name.'}</p>}
      </> : <>
        <div className="cc-heading-row"><h3>{documents !== null && orderedRecords.length ? (shownRecords.length < displayedTotal ? `${shownRecords.length} of ${displayedTotal} items` : `${shownRecords.length} ${shownRecords.length === 1 ? 'item' : 'items'}`) : 'Your source library'}</h3>{documents !== null && <span className="cc-muted cc-small">{counts.browseTotal} {counts.browseTotal === 1 ? 'artifact' : 'artifacts'} · {counts.libraryTotal} {counts.libraryTotal === 1 ? 'source' : 'sources'}</span>}</div>
        {documents === null ? (loading ? <p className="cc-muted">Loading your private library…</p> : libraryFailed ? <div className="cc-card"><p>Library couldn't load</p><button className="cc-secondary" onClick={() => void refresh()}>Retry</button></div> : <p className="cc-muted">Refresh to connect your library.</p>) : orderedRecords.length ? <>
          {shownRecords.map(r => {
            const callNote = ACCOUNT_SESSIONS && isCallNote(r);
            const tags = callNote ? r.tags?.filter(tag => tag !== 'Call note') : r.tags;
            return <button className="cc-library-item" key={r.id} onClick={() => void openDocument(r.id)}><span><span className="cc-kind">{callNote ? 'Call note' : r.sourceApp || r.kind || 'Recording'}{r.project ? ` · ${r.project}` : ''}</span><strong>{callNote ? r.title.replace(/^Call note · /, '') : r.title}</strong><small>{new Date(r.createdAt).toLocaleString()}{tags?.length ? ` · ${tags.join(' · ')}` : ''}</small>{r.status === 'uploading' && (r.totalBytes||r.expectedBytes) && <small>{uploadLabel(r.receivedBytes || 0, r.totalBytes||r.expectedBytes||0)}</small>}</span><span className={`cc-status cc-status-${r.status}`}>{statusName(r.status)}<ArrowUpRight size={14} /></span></button>;
          })}
        </> : filter ? <p className="cc-muted">{artifactCursor ? 'No items for this project in the loaded history.' : 'No items for this project.'}</p> : <div className="cc-card"><Layers size={26} /><h3>Start with a conversation that matters.</h3><p className="cc-muted">{ACCOUNT_SESSIONS ? 'Your chats, transcripts, and saved sources appear here automatically.' : 'Record or import audio, or bring a selected conversation from another assistant.'}</p></div>}
        {(hasCachedRows || artifactCursor) && <button className="cc-secondary" disabled={readingOlder} onClick={showMoreArtifacts}>{readingOlder ? 'Loading older items…' : hasCachedRows ? 'Load more' : 'Load older items'}</button>}
      </>}
      {finderOn && <LibraryFinder active={active} term={results !== null ? searchedTerm : null} excludeDocumentIds={searchDocumentIds} onMatches={setExtraMatches} onOpenDocument={id => void openDocument(id)} onShowReceipts={() => selectView('Receipts')} onShowCalls={() => selectView('Phone calls')} />}
      {archivedTalks && (!ACCOUNT_SESSIONS || archivedTalks.length > 0) && results === null && !filter && <details className="cc-fold cc-library-archived"><summary>Archived conversations ({archivedTalks.length})</summary>
        <p className="cc-muted cc-small">Talk conversations archived on this device. Archiving only hides a conversation from the Talk list; nothing is deleted.</p>
        {!archivedTalks.length && <p className="cc-muted">Nothing is archived on this device. Archive a saved conversation from Assistant → Talk and it will be listed here.</p>}
        {archivedTalks.map(talk => <details className="cc-card" key={talk.id}><summary><strong>{talk.title}</strong> · {new Date(talk.startedAt).toLocaleString()} · {talk.documentId ? 'Private library' : 'This device only'}</summary>
          {talk.lines.length ? <div className="cc-transcript">{talk.lines.map((line, i) => <p key={i}><strong>{line.role}</strong>{line.text}</p>)}</div> : !talk.documentId && <p className="cc-muted cc-small">Its transcript is not loaded here. Open it from Assistant → Talk → Archived.</p>}
          <div className="cc-action-row">{talk.documentId && <button type="button" className="cc-secondary" onClick={() => void openDocument(talk.documentId!)}>Open saved transcript</button>}{onRestoreTalk && <button type="button" className="cc-secondary" onClick={() => onRestoreTalk(talk)}>Restore to Talk list</button>}</div>
        </details>)}
      </details>}
      {!ACCOUNT_SESSIONS && askDetails}
    </>}
    {view === 'Projects' && <><div className="cc-heading-row"><h3>What you're building</h3><button className="cc-secondary" disabled={ACCOUNT_SESSIONS} onClick={() => {setProjectId(undefined);setProjectName('');setProjectDescription('');setProjectStatus('idea');setProjectUrl('');setProjectTags([]);setProjectForm(v => !v);}}><Plus size={16} />Add project</button></div>{ACCOUNT_SESSIONS && <p className="cc-muted cc-small">Project creation and editing are not available for account sign-in yet. You can explore context for saved projects.</p>}{projectForm && !ACCOUNT_SESSIONS && <section className="cc-card"><label className="cc-label">Project name<input value={projectName} maxLength={120} onChange={e => setProjectName(e.target.value)} /></label><label className="cc-label">What it does, what exists, and what's blocked<textarea value={projectDescription} onChange={e => setProjectDescription(e.target.value)} rows={5} maxLength={10000} /></label><div className="cc-two-fields"><label className="cc-label">Status<select value={projectStatus} onChange={e => setProjectStatus(e.target.value)}>{['idea', 'active', 'blocked', 'live', 'paused', 'archived'].map(s => <option key={s}>{s}</option>)}</select></label><label className="cc-label">Reference link (optional)<input type="url" value={projectUrl} onChange={e => setProjectUrl(e.target.value)} placeholder="https://…" /></label></div><button className="cc-primary" disabled={mutating || !projectName.trim()} onClick={() => void saveProject()}>Save project</button></section>}<div className="cc-project-grid">{projects.filter(p => !filter || p.name === filter).map(p => <article className="cc-card" key={p.id}><div className="cc-heading-row"><FolderKanban size={21} /><span className="cc-model-badge">{p.status || 'idea'}</span></div><h3>{p.name}</h3><p className="cc-muted">{clipText(p.description || '', 160) || 'Add context to make comparisons more useful.'}</p><button className="cc-text-button" disabled={ACCOUNT_SESSIONS} onClick={()=>{setProjectId(p.id);setProjectName(p.name);setProjectDescription(p.description||'');setProjectStatus(p.status||'idea');setProjectUrl(p.sourceUrl||'');setProjectTags([...(p.tags||[])]);setProjectForm(true);}}>Edit project</button><button className="cc-text-button" onClick={() => { setFilter(p.name); setRecordLimit(30); selectView(defaultView); }}>Explore context <ArrowUpRight size={15} /></button></article>)}</div>{!projects.length && <p className="cc-muted">{ACCOUNT_SESSIONS ? 'No saved projects in this account.' : 'Add concise project summaries so Cupcake can compare new ideas against your existing work.'}</p>}{askDetails}</>}
    {view === 'Saved thinking' && <><h3>Your thinking has a history.</h3><p className="cc-muted">Strategic answers stay here with their question, model, and source references.</p>{saved.length ? saved.map((a, i) => <AnalysisCard key={a.id || i} analysis={a} />) : <div className="cc-card">{ACCOUNT_SESSIONS ? 'No saved analyses in this account. New Library analyses are not available for account sign-in yet.' : 'Ask across the library or triage an idea to save your first analysis.'}</div>}</>}
    {isReviewView(view) && <PlanningWorkspace active={active} onWork={setFeatureBusy}/>}
    {active && view === 'Phone calls' && <PhoneCallArchive onOpenDocument={openDocument} />}
    {view === 'Receipts' && <ReceiptWorkspace onWork={setFeatureBusy}/>}
    {view === 'Saved audio' && savedAudio}
    {view === 'Connections' && !ACCOUNT_SESSIONS && <><ConnectionCheck/><h3>Bring Cupcake's context to your other AIs.</h3><p className="cc-muted">Create a separate, revocable connection for each application. A connection can search and read your library; it cannot take actions or access your financial feeds.</p><div className="cc-card cc-connector-address"><h3>Connection address</h3><code>https://automate.hales.ai/cupcake-mcp</code><p className="cc-muted">In ChatGPT, Claude, or Grok, add a custom connector with this address. Review access to your whole private library and sign in with your Cupcake password on the approval page.</p><p className="cc-muted cc-small">For access limited to selected projects, use Cursor or another client that accepts authorization headers. Create a token below and set Authorization to Bearer followed by that token.</p></div><div className="cc-card"><h3>New private connection</h3><label className="cc-label">Application name<input maxLength={100} value={connectorName} onChange={e => setConnectorName(e.target.value)} placeholder="My Cursor, Claude, or Grok" /></label><fieldset className="cc-project-access"><legend>Project access</legend><label><input type="radio" name="cc-connector-scope" checked={connectorScope==='all'} onChange={() => setConnectorScope('all')} />Whole library</label><label><input type="radio" name="cc-connector-scope" checked={connectorScope==='selected'} onChange={() => setConnectorScope('selected')} />Selected projects</label>{connectorScope==='selected' && (contextNames.length ? contextNames.map(name => <label key={name}><input type="checkbox" checked={connectorProjects.includes(name)} onChange={e => setConnectorProjects(current => e.target.checked ? [...current, name] : current.filter(x => x !== name))} />{name}</label>) : <p className="cc-muted cc-small">Add a project before limiting this connection.</p>)}</fieldset><button className="cc-primary" disabled={mutating || !connectorName.trim() || (connectorScope==='selected' && connectorProjects.length===0)} onClick={() => void createConnector()}>Create 90-day access</button>{oneTimeToken && <div className="cc-one-time"><strong>Copy this connection token now</strong><p className="cc-muted cc-small">Shown once. Keep it in the other application's private connector settings. It is separate from your Cupcake password.</p><input aria-label="New connector token" type="password" readOnly value={oneTimeToken} autoComplete="off" /><button className="cc-secondary" onClick={() => void navigator.clipboard.writeText(oneTimeToken).then(() => setCopied(true)).catch(() => setError('Copy is unavailable. Select the token field and use your device copy command.'))}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy token'}</button><button className="cc-text-button" onClick={() => { setOneTimeToken(''); setCopied(false); }}>I've saved it — hide token</button></div>}</div>{connectors.map(c => <article className="cc-card" key={c.id}><strong>{c.name}</strong><p className="cc-muted">{c.allowedProjects?.length ? c.allowedProjects.join(', ') : 'Whole library'}{c.expiresAt ? ` · Expires ${new Date(typeof c.expiresAt==='number'?c.expiresAt*1000:c.expiresAt).toLocaleDateString()}` : ''}</p><button className="cc-text-button" disabled={mutating || c.revoked} onClick={() => { if (confirm(`Revoke ${c.name}'s access to Cupcake?`)) void revokeConnector(c.id); }}>{c.revoked ? 'Revoked' : 'Revoke access'}</button></article>)}<p className="cc-muted cc-small">Work-account connectors may require your administrator. Connecting an assistant does not automatically expose its chat history to Cupcake; bring selected exports when that application does not offer a history API.</p></>}
    {isChannelView(view)&&<section aria-label="Channel messages"><div className="cc-heading-row"><h3>Channel messages</h3><button className="cc-secondary" aria-label="Refresh channel messages" disabled={channelLoading} onClick={()=>void refreshChannels()}><RefreshCw size={17}/>Refresh</button></div><p className="cc-muted">Messages saved from Telegram and WhatsApp, with each speaker kept separate. Search them alongside your other context.</p><p className="cc-muted cc-small" role="status">{channelLoading?'Loading messages…':`${channelMessages.length} shown of ${channelTotal} channel messages`}</p>{channelMessages.map(message=><button className="cc-library-item" style={{width:'100%',textAlign:'left',overflowWrap:'anywhere'}} key={message.id} onClick={()=>void openDocument(message.id)}><span style={{minWidth:0}}><span className="cc-kind">{message.speakerRole==='owner'?'Matt':message.speakerRole==='trusted-coach'?'Robyn':message.speakerRole==='assistant'?'Cupcake · AI':'Speaker unconfirmed'} · {message.sourceApp}</span><strong>Message time · {new Date(message.provenance?.occurredAt||message.createdAt).toLocaleString()}</strong><p className="cc-muted">{message.excerpt||message.title}</p></span><ArrowUpRight size={16}/></button>)}{channelCursor&&<button className="cc-secondary" disabled={channelLoading} onClick={()=>void refreshChannels(true)}>{channelLoading?'Loading…':'Load more messages'}</button>}{!channelLoading&&!channelMessages.length&&<p className="cc-muted">No captured channel messages yet.</p>}
    {ACCOUNT_SESSIONS&&<details className="cc-library-projects-fold" open={new URLSearchParams(location.search).get('view')==='projects'||undefined}><summary><FolderKanban size={16} aria-hidden="true"/><span>Projects · What I’m building{projects.length?` (${projects.length})`:''}</span></summary><div className="cc-project-grid">{projects.map(p=><article className="cc-card" key={p.id}><div className="cc-heading-row"><FolderKanban size={18}/><span className="cc-model-badge">{p.status||'idea'}</span></div><h4>{p.name}</h4><p className="cc-muted">{clipText(p.description||'',160)||'Saved project context.'}</p><button className="cc-text-button" onClick={()=>{setFilter(p.name);setRecordLimit(30);selectView(defaultView);}}>Explore context <ArrowUpRight size={15}/></button></article>)}</div>{!projects.length&&<p className="cc-muted cc-small">No saved projects in this account.</p>}</details>}
    </section>}
    </div>
    {tabs.filter(t => t !== view).map(t => <div key={t} role="tabpanel" id={`${tabId}-panel-${viewKeys[t]}`} aria-labelledby={`${tabId}-tab-${viewKeys[t]}`} hidden />)}
    {openedAnalysis&&<div className="cc-detail" role="dialog" aria-modal="false" aria-label="Saved analysis"><button className="cc-text-button" onClick={()=>setOpenedAnalysis(null)}>Close analysis</button><AnalysisCard analysis={openedAnalysis}/></div>}
    <datalist id="cc-project-names">{contextNames.map(name => <option key={name} value={name} />)}</datalist>
    {selected && <ConversationPanel key={selected.id} record={selected} onClose={() => setSelected(null)} onOpenDocument={openDocument} openingDocument={loading} onAsk={askDocument} asking={detailAsking} questionError={detailError} onOrganized={(project,tags)=>{setSelected(current=>current?{...current,project,tags}:current);void refresh(true);}} />}
    {selected && selectedTranscript && ACCOUNT_SESSIONS && selected.provenance?.eventType === 'phone.call_memory.finalized.v3' && (selected.phoneActivity || selected.journalCard !== undefined) &&
      <div className="nx-library-updates-dock"><button type="button" className="cc-text-button"
        onClick={() => { setSelected(null); openPhoneResult('phone-' + selected.id); }}>Review this call’s updates</button></div>}
    {selected && selectedTranscript && !(ACCOUNT_SESSIONS && selected.provenance?.eventType === 'phone.call_memory.finalized.v3') && (
      <details className="nx-library-updates-dock">
        <summary>Extract &amp; log updates from transcript</summary>
        <div className="nx-library-updates-dock-body">
          <VoiceUpdatesCard key={selected.id} {...memberReviewPolicy(postCall?.memberUpdates)}
            savedExercise={postCall?.exercise?.state === 'saved' ? postCall.exercise : undefined}
            suppressExercise={postCall?.activityReview?.handledExercise}
            sourceId={selected.provenance?.sessionId || selected.id} recordedAt={selected.provenance?.occurredAt || selected.createdAt}
            transcriptText={selectedTranscript} onApplied={() => void refresh(true)} />
        </div>
      </details>
    )}
  </div>;
}
