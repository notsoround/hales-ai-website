import { ACCOUNT_SESSIONS, cupcakeHref } from './accountMode';
import { useEffect, useRef, useState } from 'react';
import { useBackClose } from './nativeFeel';
import AnswerText from './AnswerText';
import { ArrowLeft, Check, Copy, Download, FileText, Loader2, Send } from 'lucide-react';
import { analysisPacket, conversationPacket, isCallNote, libraryRequest, openPrint, safeFilename, saveFile, sourceText, type Analysis, type Conversation, type Source } from './library';
import { ReadAloudButton } from './ReadAloudButton';
import { isPhoneCall } from './phoneCallHistory';

export function SourceList({ sources }: { sources?: Source[] }) {
  if (!sources?.length) return null;
  return <details className="cc-sources"><summary>{sources.length} retrieved passage{sources.length===1?'':'s'} · {new Set(sources.map(s=>s.documentId||s.id||s.url||s.title)).size} source document(s) · open originals</summary><ul>{sources.map((s, i) => <li key={i}>{s.url?.startsWith('https://hales.ai/cupcake?')?<a href={cupcakeHref(s.url)} target="_blank" rel="noopener noreferrer">{sourceText({ ...s, url: undefined })} ↗</a>:sourceText({ ...s, url: undefined })}{s.text && <blockquote>{s.text}</blockquote>}</li>)}</ul></details>;
}
/** `hideUnavailable` leaves out actions this sign-in cannot use (a call transcript shows no dead ends). */
export function AnalysisCard({ analysis, hideUnavailable = false }: { analysis: Analysis; hideUnavailable?: boolean }) {
  const quiet = hideUnavailable && ACCOUNT_SESSIONS;
  const [copied, setCopied] = useState(false); const [error, setError] = useState('');
  const [decisionOpen,setDecisionOpen]=useState(false);const [decision,setDecision]=useState('');const [saving,setSaving]=useState(false);const [saved,setSaved]=useState(false);
  async function saveDecision(){if(ACCOUNT_SESSIONS||!decision.trim()||saving)return;setSaving(true);setError('');try{await libraryRequest({action:'decision_save',text:decision.trim(),type:'decision',status:'open',sourceIds:[...new Set((analysis.sources||[]).map(s=>s.documentId).filter((id):id is string=>!!id&&/^(doc|rec|analysis|project)_[a-f0-9]{32}$/.test(id)))].slice(0,12)});setSaved(true);setDecisionOpen(false);setDecision('');}catch(e){setError((e as Error).message);}finally{setSaving(false);}}
  const lines = (analysis.reply || '').split('\n').map(line => line.trim()).filter(Boolean);
  const lastLine = lines[lines.length - 1] || '';
  return <article className="cc-analysis"><div className="cc-analysis-meta"><span>{analysis.model || 'Saved analysis'}</span>{analysis.createdAt && <time>{new Date(analysis.createdAt).toLocaleString()}</time>}</div>{analysis.message && <h3>{analysis.message}</h3>}<AnswerText text={analysis.reply||''}/><p className="cc-muted cc-small">Saved in your library. Cupcake can find this answer later. It stays an interpretation until you save a decision in your own words.</p><SourceList sources={analysis.sources} /><div className="cc-answer-actions"><ReadAloudButton text={analysis.reply || ''} label="Play answer" /><button className="cc-text-button" onClick={() => void navigator.clipboard.writeText(analysis.reply || '').then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => setError('Copy is unavailable in this browser. Use Download instead.'))}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy answer'}</button><button className="cc-text-button" onClick={() => saveFile(analysisPacket(analysis), `${safeFilename(analysis.message || 'Cupcake analysis')}.md`)}><Download size={15} />Download answer</button>{!quiet&&<button className="cc-text-button" disabled={ACCOUNT_SESSIONS} onClick={()=>{setDecisionOpen(v=>!v);setSaved(false);}}>Save a decision</button>}</div>{ACCOUNT_SESSIONS&&!quiet&&<p className="cc-muted cc-small">Saving decisions is not available for account sign-in yet. Your saved answer, sources and downloads remain available.</p>}{decisionOpen&&!ACCOUNT_SESSIONS&&<div className="cc-decision-form"><label className="cc-label">What have you decided?<textarea rows={3} value={decision} onChange={e=>setDecision(e.target.value)} maxLength={4000} placeholder="In your own words: what to do, what to avoid, or what to remember…"/></label>{lastLine && <button type="button" className="cc-text-button" onClick={() => setDecision(lastLine.slice(0, 4000))}>Use the last line from this answer</button>}<p className="cc-muted cc-small">Your reviewed decision goes into the decision register and becomes searchable across Cupcake. The AI's proposal and original source stay unchanged.</p><button className="cc-primary" disabled={saving||!decision.trim()} onClick={()=>void saveDecision()}>{saving?'Saving…':'Save my decision'}</button></div>}{saved&&<p className="cc-notice" role="status">Your decision is saved in the private library. Review your day lists it with your other decisions.</p>}{error && <p role="alert">{error}</p>}</article>;
}

export default function ConversationPanel({ record, onClose, onAsk, onRetry, onOpenDocument, onOrganized, asking, questionError, openingDocument = false, retrying = false }: {
  record: Conversation; onClose: () => void; onAsk: (message: string) => Promise<void>; onRetry?: () => void;
  onOpenDocument?: (id: string) => Promise<void>; openingDocument?: boolean;
  asking: boolean; questionError?: string; retrying?: boolean; onOrganized?: (project:string,tags:string[])=>void;
}) {
  // A phone call opened from the call list is named in the address (&call=<id>): Back closes it, and closing clears it.
  const phoneCall = isPhoneCall(record);
  const linkedCall = () => phoneCall && new URLSearchParams(location.search).get('call') === record.id;
  const wasLinked = useRef(linkedCall());
  const latestClose = useRef(onClose); latestClose.current = onClose;
  function close() {
    if (linkedCall()) {
      if ((history.state as { callOpened?: boolean } | null)?.callOpened) { history.back(); return; }
      const url = new URL(location.href); url.searchParams.delete('call');
      history.replaceState(history.state, '', url);
    }
    onClose();
  }
  useEffect(() => {
    if (!wasLinked.current) return;
    const left = () => { if (new URLSearchParams(location.search).get('call') !== record.id) latestClose.current(); };
    window.addEventListener('popstate', left);
    return () => window.removeEventListener('popstate', left);
  }, [record.id]);
  useBackClose(true, close);
  // Account sign-in cannot organize or ask about a saved source yet. A call transcript leaves those out instead of explaining them.
  const callOnly = phoneCall && ACCOUNT_SESSIONS;
  const [question, setQuestion] = useState(''); const [exportError, setExportError] = useState('');
  const [organizing,setOrganizing]=useState(false);const [organizeLoading,setOrganizeLoading]=useState(false);const [project,setProject]=useState(record.project||'');const [topics,setTopics]=useState((record.tags||[]).join(', '));const [organizeError,setOrganizeError]=useState('');
  async function openOrganization(){if(ACCOUNT_SESSIONS)return;setOrganizing(true);setOrganizeLoading(true);setOrganizeError('');try{const d=await libraryRequest<{document:Conversation}>({action:'fetch',id:record.id});setProject(d.document.project||'');setTopics((d.document.tags||[]).join(', '));}catch(e){setOrganizeError((e as Error).message);}finally{setOrganizeLoading(false);}}
  async function saveOrganization(){if(ACCOUNT_SESSIONS||organizeLoading||organizeError)return;setOrganizeLoading(true);const tags=topics.split(',').map(t=>t.trim()).filter(Boolean);try{await libraryRequest({action:'tag',id:record.id,project:project.trim(),tags});onOrganized?.(project.trim(),tags);setOrganizing(false);}catch(e){setOrganizeError((e as Error).message);}finally{setOrganizeLoading(false);}}
  const ready = record.status === 'ready';
  const stored = record.status === 'stored';
  const transcribed = record.status === 'transcribed';
  const isRecording = record.kind === 'recording' || /^(?:rec_)?[a-f0-9]{32}$/.test(record.id) || !!record.transcript;
  const isChannelMessage=record.provenance?.sourceSystem==='openclaw-conversation';
  const callLabel = record.sourceApp === 'Cupcake phone transcript' ? 'Phone call · transcript' : 'Phone call · saved record';
  const sourceType = phoneCall && !isRecording ? (record.sourceApp === 'Cupcake phone transcript' ? 'Transcript' : 'Saved record') : isChannelMessage ? 'Captured channel message' : isRecording ? 'Recording' : record.kind === 'note' ? 'Imported note' : 'Imported conversation';
  const latestModel = [...(record.chat || [])].reverse().find(m => m.role !== 'user' && m.model)?.model || record.chatModel;
  async function submit() { const message = question.trim(); if (ACCOUNT_SESSIONS || !message || asking || !ready) return; try { await onAsk(message); setQuestion(''); } catch { /* Keep the draft question for retry. */ } }
  const backToLibrary = <button className="cc-text-button" onClick={close}><ArrowLeft size={17} />Back to library</button>;
  if (ACCOUNT_SESSIONS && isCallNote(record)) {
    const original = Array.isArray(record.sourceIds) && record.sourceIds.length === 1 ? record.sourceIds[0] : null;
    const canOpenOriginal = typeof original === 'string' && original !== record.id && /^(?:doc|rec)_[a-f0-9]{32}$/.test(original);
    return <div className="cc-detail" role="dialog" aria-modal="false" aria-label="Call note">
      {backToLibrary}
      <h2>Call note</h2>
      <time className="cc-muted cc-small" dateTime={record.createdAt}>{new Date(record.createdAt).toLocaleString()}</time>
      <p className="cc-call-note-body">{record.text}</p>
      {canOpenOriginal && onOpenDocument &&
        <button className="cc-secondary" disabled={openingDocument} onClick={() => void onOpenDocument(original)}>
          <FileText size={16} aria-hidden="true" />{openingDocument ? 'Opening call…' : 'Open original call'}
        </button>}
      {questionError && <p role="alert" className="cc-error">{questionError}</p>}
    </div>;
  }
  return <div className="cc-detail" role="dialog" aria-modal="false" aria-label={phoneCall ? 'Phone call details' : 'Conversation details'}>
    {backToLibrary}
    <div className="cc-analysis-meta"><span>{phoneCall ? callLabel : record.sourceApp ? `${record.sourceApp} · ${sourceType}` : sourceType}</span><time>{new Date(record.createdAt).toLocaleString()}</time></div>
    <h2>{record.title}</h2>
    {callOnly ? (record.project || !!record.tags?.length) && <p className="cc-muted cc-small">{[record.project, ...(record.tags || [])].filter(Boolean).join(' · ')}</p> : <div className="cc-heading-row"><span className="cc-muted cc-small">{record.project||'Unfiled'}{record.tags?.length?` · ${record.tags.join(' · ')}`:''}</span>{!ACCOUNT_SESSIONS&&<button className="cc-text-button" onClick={()=>void openOrganization()}>Organize</button>}</div>}
    {organizing&&!ACCOUNT_SESSIONS&&<div className="cc-card"><label className="cc-label">Project<input value={project} onChange={e=>setProject(e.target.value)} disabled={organizeLoading} maxLength={120} placeholder="Choose a useful project or area"/></label><label className="cc-label">Topics, separated by commas<input value={topics} onChange={e=>setTopics(e.target.value)} disabled={organizeLoading} maxLength={400} placeholder="strategy, follow-up, product"/></label>{organizeError&&<p role="alert">{organizeError}</p>}<div className="cc-action-row"><button className="cc-primary" disabled={organizeLoading||!!organizeError} onClick={()=>void saveOrganization()}>{organizeLoading?'Loading…':'Save organization'}</button><button className="cc-text-button" onClick={()=>setOrganizing(false)}>Cancel</button></div></div>}
    <div className="cc-export-bar"><span><FileText size={17} />{isChannelMessage?'Captured message source':phoneCall?'Complete call packet':'Complete conversation packet'}</span><div><button onClick={() => saveFile(conversationPacket(record), `${safeFilename(record.title)}.md`)}>Markdown</button><button onClick={() => saveFile(conversationPacket(record, 'text'), `${safeFilename(record.title)}.txt`, 'text/plain;charset=utf-8')}>Text</button><button onClick={() => { try { openPrint(record.title, conversationPacket(record, 'text')); } catch (e) { setExportError((e as Error).message); } }}>PDF / Print</button></div></div>
    <p className="cc-muted cc-small">Includes the source, summary, commitments, saved questions and answers, and available model details. Markdown works well for bringing selected context into another AI.</p>
    {exportError && <p role="alert" className="cc-error">{exportError}</p>}
    {!ready && <div className="cc-card"><strong>{transcribed ? 'Transcript saved' : stored ? 'Original audio saved' : record.status === 'failed' ? 'Processing needs attention' : record.status === 'uploading' ? 'Your recording is uploading' : 'Preparing your transcript…'}</strong>{record.error && <p role="alert">{record.error}</p>}<p>{transcribed ? 'Complete clip transcribed' : record.phase || record.status}{!transcribed && record.progress ? ` · ${record.progress.completed} / ${record.progress.total} sections` : ''}</p><p className="cc-muted">{transcribed ? 'Speech-to-text may contain errors. Your original is retained. No summary is included.' : stored ? 'This original is archived. Transcription and summaries have not been started.' : record.status === 'uploading' ? 'Keep the uploading device and page open until the transfer finishes.' : 'Your original is retained. Processing continues when you leave this page.'}</p>{record.status === 'failed' && onRetry && <button className="cc-primary" disabled={retrying} onClick={onRetry}>Retry incomplete processing</button>}</div>}
    {callOnly ? (!!record.chat?.length || !!record.analyses?.length) && <section className="cc-conversation-ask"><h3>Saved questions and answers</h3>
      {(record.chat || []).map((m, i) => m.role === 'user' ? <div className="cc-question-bubble" key={i}><strong>You</strong><p>{m.text || m.content}</p></div> : <AnalysisCard key={i} hideUnavailable analysis={{ reply: m.text || m.content, model: m.model, createdAt: m.createdAt, sources: m.sources }} />)}
      {record.analyses?.map((a, i) => <AnalysisCard key={a.id || i} hideUnavailable analysis={a} />)}
    </section> : <section className="cc-conversation-ask"><h3>Think this through with Cupcake</h3>{ACCOUNT_SESSIONS ? <p className="cc-muted">Questions about a saved source are not available for account sign-in yet. You can read its saved answers and sources below, or start a conversation in Assistant → Text.</p> : <p className="cc-muted">Ask for a strategy, challenge an assumption, compare options, or pull out the next move. The answer is saved with this source. A recording or talk is evidence of what was said. It becomes a decision only when you save one. Ask across your library when you want talks, notes, tips, and decisions considered together.</p>}{latestModel && <span className="cc-model-badge">Last answer · {latestModel}</span>}
      {(record.chat || []).map((m, i) => m.role === 'user' ? <div className="cc-question-bubble" key={i}><strong>You</strong><p>{m.text || m.content}</p></div> : <AnalysisCard key={i} analysis={{ reply: m.text || m.content, model: m.model, createdAt: m.createdAt, sources: m.sources }} />)}
      {record.analyses?.map((a, i) => <AnalysisCard key={a.id || i} analysis={a} />)}
      {asking && <div className="cc-thinking" role="status" aria-live="polite"><Loader2 className="cc-spin" size={18} /><span>Cupcake is reading the evidence and thinking…<small>Long conversations can take a minute or two. Your question is being processed.</small></span></div>}
      {questionError && <div className="cc-error" role="alert">{questionError}</div>}
      {!ready && !ACCOUNT_SESSIONS && <p className="cc-muted">{transcribed ? 'Your transcript is saved. Follow-up questions are not available for this account yet.' : stored ? 'This saved audio has no transcript to ask about.' : 'Questions become available after transcription finishes.'}</p>}
      {!ACCOUNT_SESSIONS&&<form className="cc-ask" onSubmit={e => { e.preventDefault(); void submit(); }}><textarea aria-label="Question about this conversation" value={question} onChange={e => setQuestion(e.target.value)} maxLength={4000} rows={3} disabled={asking || ACCOUNT_SESSIONS} placeholder="Challenge my plan. What am I missing, and what would you do next?" /><button className="cc-primary" disabled={ACCOUNT_SESSIONS || asking || !question.trim() || !ready} aria-label="Ask Cupcake">{asking ? <Loader2 className="cc-spin" size={18} /> : <Send size={18} />}</button></form>}
    </section>}
    {isRecording ? <><h3>Summary</h3><p className="cc-answer-text">{record.summary || 'No summary saved.'}</p>{!!record.keyPoints?.length && <ul>{record.keyPoints.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      <h3>Commitments to review</h3>{record.commitments?.length ? record.commitments.map((c, i) => <div className="cc-card" key={i}><strong>{c.text}</strong><p>{c.owner || 'Owner unclear'} · {c.dueDate || 'No date stated'}</p>{c.evidence && <blockquote>{c.evidence}</blockquote>}</div>) : <p className="cc-muted">{ready ? 'No explicit commitments identified.' : transcribed ? 'No commitments have been extracted from this transcript.' : stored ? 'No transcript or commitments are saved for this original.' : 'Commitments will appear after processing.'}</p>}
      <details><summary>Read full transcript</summary><pre>{record.transcript || (transcribed ? record.text || 'No speech text was returned for this clip.' : stored ? 'This original has not been transcribed.' : 'Not available yet.')}</pre></details>
    </> : <><h3>{sourceType}</h3><p className="cc-answer-text">{record.text || 'Imported content is not available yet.'}</p></>}
    <p className="cc-muted cc-small">Source text and AI conclusions remain separate. No actions are taken from these notes.</p>
  </div>;
}
