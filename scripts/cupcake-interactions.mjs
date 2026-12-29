// Run at website root: node scripts/cupcake-interactions.mjs /path/to/web.json [test-exit-status.log]
// Source inventory only. A JSX occurrence may be conditional or repeated at runtime.
// Durable IDs depend on the component and action, never their line number.
// No request bodies, user-supplied labels, JSX expressions or live data are exported.
import {readFileSync, writeFileSync, readdirSync} from 'node:fs';
import {basename} from 'node:path';
import {createHash} from 'node:crypto';
import ts from 'typescript';

const path = process.argv[2] ?? 'web.json';
const root = 'src/components/cupcake';
const shell = 'src/pages/cupcake/sandbox/cupcakegpt/page.tsx';
const online = 'Web · mobile and desktop';
const index = [], controls = [], used = new Set(), instances = new Map();
const clean = s => s.replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const human = s => clean(s.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[-_]/g,' '));
const slug = x => basename(x, '.tsx');
function add(kind, name, entry, action, result, check, refs, routes, key, platform=online) {
  const id = 'W' + createHash('sha256').update([kind, key || name].join('/')).digest('hex').slice(0,10);
  if (used.has(id)) throw Error('Duplicate surface ' + name);
  used.add(id);
  index.push({id,kind,name,platform,entry,action,result,check,evidence:'Source inspected · expected behavior, no live write claimed',refs:[...new Set(refs)],routes});
  return id;
}
function line(file,text) {
  const lines=readFileSync(file,'utf8').split('\n');
  const n=lines.findIndex(l=>l.includes(text));
  if(n<0) throw Error('Missing entry '+text+' in '+file);
  return file+':'+(n+1);
}
const domains=[
  [/Membership|Billing/i,['O06'],'membership and entitlement status'],
  [/Deletion|AccountClosure/i,['O02'],'the deletion request status'],
  [/OriginalDownloads|ExportBundle/i,['O01'],'the current account export'],
  [/PhoneProof/i,['N04'],'the verified contact'],
  [/AppleHealth|IPhoneHealth|IPhoneSetup/i,['N07','N08'],'the verified Apple Health upload'],
  [/AndroidStepSetup|Android Step Setup/i,['N10','T01'],'the Android app link, verified upload and Today step count'],
  [/HealthConnect|AndroidHealth/i,['N10'],'the verified Android upload'],
  [/Workout|FitnessActivity|FitnessWorkspace/i,['T01','T03'],'the daily steps and exercise log'],
  [/CashEntries|CashDay|CardActivity/i,['F07','F09'],'the daily purchase and refund totals'],
  [/MaintenanceEstimator/i,['T04'],'the estimated daily energy target'],
  [/FirstVisit|InstallInstructions|InvitationEntry|Signup|Splash|AccountJoin/i,['N01'],'the active session and first screen'],
  [/EngagementPicker|AccentHeat/i,['V09'],'the selected coaching intensity'],
  [/Scenes|Questions|ReadQuestion|CalendarDateFields/i,['N02'],'the saved setup draft and next question'],
  [/ConnectionCheck|ConnectionsHub/i,['L06','L07'],'connection status and permitted scope'],
  [/ClientRoster/i,['L08'],'the authorized report list'],
  [/DayDiary|QuickReset/i,['T05','L03'],'the selected day and saved reflection'],
  [/NoirCharts/i,['T04','T05'],'the selected metric, date and units'],
  [/PersonalOutcome|OutcomeForm|Outcomes/i,['L03'],'the dated win or loss and its notes'],
  [/SavedMealDialog|MealDialog|MealCamera|SnapView/i,['F01','F02'],'the original meal, serving and nutrition history'],
  [/Robyn|DaySheet|ExportMenu/i,['L08'],'the selected report and shared data scope'],
  [/SharingControls|AccountAiControls|Privacy|ReportReply/i,['O01'],'the current account and sharing preferences'],
  [/CupcakeStudio/i,['V02','L01'],'the active voice, microphone or recording state'],
  [/Energy|ExerciseQuickLog/i,['T03','T04'],'the workout and daily energy totals'],
  [/VoiceHistory|PostCall|VoiceSave|VoiceUpdates|TalkHistory|VoicePost|PhoneCallHistory|VoiceExercise|ConversationPanel/i, ['V06','V02'],'call history and the saved records'],
  [/Missed|Notif|Bell/i, ['V07'],'the review inbox and its unread count'],
  [/MeetCupcake|WelcomeCall/i,['V04','N04'],'welcome status and call eligibility'],
  [/Character|GuidePicker|Avatar|Persona\b|Appearance|Outfit/i,['V09','N03'],'the selected guide, portrait and voice'],
  [/Contact|PhoneSetup|PhoneVerification/i,['N04'],'the verified phone in settings'],
  [/Interview|Onboarding|Guided|Intake|MeasurePicker/i,['N02'],'the current setup step and review screen'],
  [/Login|Join|Auth|Session|Menu|Launch|Navigation|SignIn|TestFlight|Invite/i,['N01'],'the correct account destination'],
  [/Step/i,['T01','T02'],'the highest device total and distinct manual additions'],
  [/Workout|Exercise|Training/i,['T03'],'the workout log and daily totals'],
  [/DailySleep|Sleep|Night/i,['T06'],'sleep history and source date'],
  [/Weight|Weigh|BodyMeasure/i,['T09'],'weight history and Today'],
  [/Fast|Rhythm|Timing/i,['T07','N06'],'the displayed eating window'],
  [/Glucose|CGM/i,['T08'],'the newest glucose sample and its timestamp'],
  [/ReceiptMeal|MealLink|Course/i,['F04','F05'],'the meal group and single receipt link'],
  [/Receipt/i,['F03','F11'],'the receipt detail and bank match'],
  [/Purchase|Spending|Bank|Reconcile|Saves/i,['F07','F11'],'the purchase list and net total'],
  [/Meal|Photo|Food|Nutrition|Snack|Portion|RepeatOrder|Camera/i,['F01','F02'],'the saved meal, servings and nutrition totals'],
  [/Energy/i,['T04'],'daily energy and activity'],
  [/Clock|TimeWorkspace|Recap|Score/i,['T05'],'the selected period and recap'],
  [/Settings|Privacy|Delete|Closure|Export/i,['O01','O02'],'account settings and privacy controls'],
  [/Plan|Task|Reminder|Commitment/i,['L04'],'open commitments and scheduled reminders'],
  [/Record|Transcript|Dictat/i,['L01','L02'],'the recording and transcript status'],
  [/Native|HealthSync|Device/i,['N07','N10'],'the latest verified device upload'],
  [/Call|Voice|Mic|Talk|Audio/i,['V02'],'the call session and completion status'],
  [/Coach|Report|Robyn/i,['L08'],'the selected report and access scope'],
  [/Library|Memory|Chat|Project|Assistant|WebSearch/i,['L03','L07'],'the selected thread or library item'],
  [/CheckIn|Outcome|Journal|Log|Review|Note/i,['L03','V06'],'the selected entry and confirmation'],
  [/Today|Dashboard|Pulse|Dial|Weekly|Timeline/i,['T04','T05'],'Today and the selected period'],
];
function domain(s){return domains.find(([rule])=>rule.test(s))?.slice(1) ?? [['O04'],'the selected screen'];}
for(const [name,entry,refs,routes,outcome] of [
  ['Member','/cupcake/account',[line('src/main.tsx','<AccountPage'),line('src/App.tsx',"'/cupcake/account'")],['N01'],'Session gate followed by member dashboard'],
  ['Private','/cupcake',[line('src/App.tsx','case "cupcake"')],['N01','L06'],'Private dashboard behind its own access check'],
  ['Coach','/cupcake/robyn',[line('src/main.tsx','isRobynView ?')],['L08'],'Scoped coach report'],
  ['Guided preview','/cupcake/account?setup=preview',[line('src/main.tsx','<SetupPreview')],['N02'],'Setup preview without a member session'],
  ['Sandbox index','/cupcake/sandbox',[line('src/App.tsx','case "cupcake-sandbox"')],['O04'],'Sandbox list'],
  ['Sandbox projects','/cupcake/sandbox/<slug>',[line('src/App.tsx','const SandboxComponent')],['O04'],'Matching project or missing-page state'],
  ['Cupcake alias','/cupcake/sandbox/cupcakegpt',[line('src/App.tsx','const SandboxComponent'),shell+':1'],['N01'],'Cupcake dashboard'],
]) add('Page',name,entry,'Open directly and reload',outcome,'Verify account boundary, deep link, loading state and back navigation.',refs,routes);

function values(file,name) {
  const src=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  let list;
  function visit(node) {
    if(ts.isVariableDeclaration(node)&&node.name.getText(src)===name){
      let exp=node.initializer;
      while(ts.isAsExpression(exp)) exp=exp.expression;
      if(ts.isArrayLiteralExpression(exp)) list=exp.elements.map(e=>[e.text,file+':'+(src.getLineAndCharacterOfPosition(e.getStart(src)).line+1)]);
    }
    ts.forEachChild(node,visit);
  }
  visit(src);
  if (!list?.length) throw Error('Missing '+name);
  return list;
}
const tabs={
  feed:['Today','T01 T04 T05'],talk:['Talk','V02 V06'],record:['Record','L01 L02'],library:['Library','L03 L07'],chat:['Chat','L03'],
  snap:['Food and photos','F01 F02 F03'],week:['Week','T05 L08'],fitness:['Fitness','T01 T02 T03 T09'],reports:['Reports','L08'],clock:['Clock','T05'],'voice-history':['Call history','V06 V07'],
};
for(const [k,ref] of values(shell,'TAB_KEYS')){
  const [name,r]=tabs[k];
  add('Tab',name,'?tab='+k,'Open '+name+' in the supported shell','Selected view with the current account context','Reload the deep link, change tabs and return. Check the selected state and data freshness.',[ref],r.split(' '),'shell/'+k);
}
for(const [step,ref] of values(root+'/onboarding/model.ts','order')){
  add('Page','Setup · '+human(step),'Guided setup when eligible','Review '+human(step)+' and continue','Advance one applicable step or display a correction','Back and resume preserve choices. Optional branches must match the final review.',[ref,line(root+'/onboarding/model.ts','function sequence')],['N02'],'setup/'+step);
}
const library=root+'/LibraryWorkspace.tsx';
const viewKeys=Object.fromEntries([...readFileSync(library,'utf8').matchAll(/^  '([^']+)': '([a-z]+)',/gm)].map(m=>[m[1],m[2]]));
for(const [mode,url] of [['accountTabs','/cupcake/account'],['legacyTabs','/cupcake']]){
  for(const [tab,ref] of values(library,mode)){
    const key=viewKeys[tab];
    if(!key) throw Error('No view for '+tab);
    const r={calls:['V06','V07'],planning:['L04'],audio:['L01','L02'],receipts:['F03','F04','F11'],projects:['L07'],connections:['L06','L07']};
    add('Tab','Library · '+tab,url+'?tab=library&view='+key,'Choose '+tab,tab+' panel under the active identity','Navigate from the menu, reload, switch views and return.',[ref,line(library,"'"+tab+"':")],r[key]||['L03'],'library/'+mode+'/'+key);
  }
}
for(const [file,expr,entry] of [
  ['AccountFoodSections.tsx', /\{ key: '([^']+)', label: '([^']+)'/g,'Food'],
  ['AccountCoachView.tsx', /\{key:'([^']+)',title:'([^']+)',node:/g,'Reports'],
]){
  const f=root+'/'+file;
  const text=readFileSync(f,'utf8');
  for(const match of text.matchAll(expr)){
    const [,key,tab]=match;
    const phone=entry==='Food'&&match.index<text.indexOf('const desktopSections');
    const platform=entry==='Food'?(phone?'Web · phone':'Web · desktop'):online;
    const ref=f+':'+(text.slice(0,match.index).split('\n').length);
    const routes=entry==='Food'?(key==='receipts'?['F03','F04']:['F01','F02']):[...new Set(['L08',...domain(key)[0]])];
    add('Tab',entry+' · '+tab,entry+' sections','Choose '+tab,'Selected '+tab+' panel','Navigate away and back. Preserve the selected day, range and draft.',[ref],routes,entry+'/'+platform+'/'+key,platform);
  }
}
for(const [tab,routes] of [['manual',['F04','F07']],['uploads',['F03']],['bank',['F07','F11']]]) {
  const f=root+'/receiptNavigation.ts';
  add('Tab','Receipts · '+tab,'Food or Library → Receipts','Open receiptTab='+tab+(tab==='manual'?' with receipt and transaction IDs':''),'Receipt or bank matching workspace','Return to the original view. Confirm the same purchase appears once.',[line(f,"'"+tab+"'")],routes);
}
add('Popup','Action confirmation','Private library or account action','Review the request and choose or cancel','One decision returned to caller','Cancel, Escape and double tap must settle only once.',[line(root+'/appConfirm.ts',"createElement('dialog')"),line(root+'/library.ts','appConfirm(')],['L06','O01']);
const sourceFiles=[...readdirSync(root,{recursive:true}).filter(x=>x.endsWith('.tsx')).map(x=>root+'/'+x),shell,'src/pages/cupcake/robyn/page.tsx','src/pages/cupcake/sandbox/page.tsx'].sort();
const populations=[], groups=new Map(), repetition=new Map();
for(const file of sourceFiles) {
  const src=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const ref=node=>file+':'+(src.getLineAndCharacterOfPosition(node.getStart(src)).line+1);
  function visit(node,owner) {
    if(ts.isFunctionDeclaration(node)&&node.name) owner=node.name.text;
    if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&/^[A-Z]/.test(node.name.text)&&node.initializer&&ts.isArrowFunction(node.initializer)) owner=node.name.text;
    if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)) {
      const tag=node.tagName.getText(src);
      const attrs=Object.fromEntries(node.attributes.properties.filter(ts.isJsxAttribute).map(a=>[a.name.getText(src),a.initializer&&ts.isStringLiteral(a.initializer)?a.initializer.text:true]));
      if(/^[A-Z]/.test(tag)){
        if(!instances.has(tag)) instances.set(tag,[]);
        instances.get(tag).push(ref(node));
      }
      const text=ts.isJsxElement(node.parent)?node.parent.children.filter(ts.isJsxText).map(n=>clean(n.text)).filter(Boolean).join(' '):'';
      const title=[attrs['aria-label'],attrs.heading,attrs.label,attrs.title,text].find(s=>typeof s==='string'&&s.length&&s.length<=84);
      const popup=tag==='dialog'||['dialog','alertdialog','menu','listbox'].includes(attrs.role)||attrs.id==='cupcake-menu'||['SignalSheet','MealDialog','SavedMealDialog'].includes(tag)||attrs['aria-modal'];
      if(popup||attrs.role==='tablist') populations.push({file,owner,tag,ref:ref(node),title,kind:popup?'Popup':'Tab'});
      const events=Object.keys(attrs).filter(a=>/^on(?:Click|Submit|Change|KeyDown|Drop|Paste|TouchStart|PointerDown|DoubleClick|Toggle)$/.test(a));
      if(events.length||['button','input','textarea','select','a','summary','form'].includes(tag)||attrs.role==='button') {
        const key=file+'/'+owner;
        if(!groups.has(key)) groups.set(key,{file,owner,items:[]});
        groups.get(key).items.push({ref:ref(node),tag,label:clean(title||tag),events});
      }
    }
    if(ts.isCallExpression(node)&&['window.alert','window.prompt','window.confirm','appConfirm','confirm','alert','prompt'].includes(node.expression.getText(src)) &&
        (node.expression.getText(src)!=='confirm' || node.arguments.some(a=>ts.isStringLiteral(a)||ts.isTemplateExpression(a))))
      populations.push({file,owner,tag:node.expression.getText(src),ref:ref(node),kind:'Popup'});
    ts.forEachChild(node,n=>visit(n,owner));
  }
  visit(src,slug(file));
}
for(const {file,owner,tag,ref,title,kind} of populations){
  const subject=human(owner);
  const label=tag==='dialog'||tag==='div'||tag==='form'?'dialog':human(tag);
  const name=title?clean(title)+' · '+subject:subject+' · '+label;
  const key=file+'/'+owner+'/'+tag+'/'+name;
  const n=(repetition.get(key)??0)+1;
  repetition.set(key,n);
  const [routes,destination]=domain([title,tag,owner,slug(file)].join(' '));
  const popup=kind==='Popup';
  add(kind,name+(n>1?' ('+n+')':''),subject,'Open '+(title||label)+' from '+subject,'Inspect '+destination+(popup?' after dismissal':' after selection'),popup?'Check short viewport, keyboard, focus, cancel, retry and single commit.':'Verify selected state, scroll and keyboard navigation.',[ref,...(instances.get(owner)||[])],routes,key+'/'+n);
}
for(const [key,{owner,items,file}] of groups) {
  const subject=human(owner);
  const [routes,destination]=domain(owner+' '+slug(file));
  const names=[...new Set(items.filter(i=>i.tag!==i.label).map(i=>i.label))];
  const actions=[...new Set(items.flatMap(i=>i.events))];
  const id=add('Interaction',subject+(owner!==slug(file)?' · '+human(slug(file)):''),subject+' · '+items.length+' source controls',
    names.slice(0,5).join(' / ')||actions.join(', ')||items[0].tag,'Verify '+destination+' after interaction',
    'Test disabled and error states, retry after failure, then verify persistence for writes.',[...items.map(i=>i.ref),...(instances.get(owner)||[])],routes,key);
  controls.push(...items.map(i=>({id,...i})));
}
// Accept exit statuses from a fresh synthetic test run. Never mark the whole
// page verified from one test, or infer a passing test from its existence.
if(process.argv[3]){
  const passed=new Map(readFileSync(process.argv[3],'utf8').trim().split(/\n/).map(l=>l.trim().split(/\s+/)));
  const evidence=[
    ['interaction-viewport',/^(Log a weigh-in ·|Log a meal manually ·|Quick Log Capture · Signal Sheet)/,'Chromium and WebKit at 320, 384 and 1280 px. Keyboard pan, field visibility, Escape and scroll unlock. Weigh-in also exercised lost response and duplicate submit.'],
    ['pilot-popup-fit',/^(Settings · Cupcake Settings|Cupcake privacy and deletion ·|Notifications Popover · dialog|Review · dialog)/,'Settings, privacy, voice and notifications geometry at 320, 384 and 390 px in Chromium and WebKit.'],
    ['account-menu-destinations',/^(Cupcake menu ·|Library · (Phone calls|Review My Day|Receipts|All Content)$)/,'Member destination, return and focus in Chromium and WebKit.'],
    ['fitness-step-days',/^(Fitness|Today)$/,'Synthetic foreground step refresh, device comparison, manual activity and delayed weight reads.'],
    ['photo-question-readback',/^Photo Clarification Sheet · dialog/,'Synthetic photo answer and receipt agreement.'],
  ];
  for(const item of index){
    for(const [test,match,detail] of evidence) {
      if(passed.get(test)!=='0'||!match.test(item.name)||item.entry.startsWith('/cupcake?'))continue;
      if(item.name==='Review · dialog'&&!item.refs[0].includes('AccountAiControls')) continue;
      item.evidence='Simulated · '+test+'.test.mjs · '+detail;
      break;
    }
  }
}
index.sort((a,b)=>a.id.localeCompare(b.id));
if(!path.endsWith('.json')) throw Error('Output must end in .json');
writeFileSync(path,JSON.stringify(index,null,2)+'\n');
writeFileSync(path.slice(0,-5)+'-controls.json',JSON.stringify(controls,null,2)+'\n');
console.log({files:sourceFiles.length,controls:controls.length,items:index.length,...Object.fromEntries(['Page','Tab','Popup','Interaction'].map(k=>[k,index.filter(r=>r.kind===k).length]))});
