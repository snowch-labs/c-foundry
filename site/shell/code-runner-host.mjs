// Copyright © 2026 Christopher Snow.
import {CodeRunner} from './code-runner.mjs';
import {mountRuntimeRecovery} from './runtime-recovery.mjs';
import {badgeGlyph} from './header-controls.mjs';
import {idleChoices,idleMinutes,preferenceKeys,wasmSize,elapsedTime} from './code-runner-settings.mjs';
// Learner-facing panel and introduction text. Entries marked HTML are inserted as markup.
export const defaultText={
  label:'Code runner',
  memoryLabel:'<abbr title="WebAssembly">WASM</abbr> memory allocated', // HTML
  timeLabel:'Last successful compile and run',
  measureNote:'Memory is the last reported allocation, excluding other browser memory. Time is browser work on this computer’s CPU, not execution time on the hardware being taught.',
  keepReady:'Keep ready between runs',
  timeoutHelp:'Frees memory after this time without a run. Saved in this browser.',
  timeoutUnsaved:'Applies to this tab. The browser could not save this setting.',
  close:'Close',start:'Start code runner',stopRun:'Stop run',stopStartup:'Stop startup',free:'Free memory',
  stopNote:'Stopping keeps your code and results.',startupStopped:'Startup stopped.',
  states:{neutral:'not initialised',starting:'initialising',busy:'busy',ready:'ready',unavailable:'unavailable'},
  names:{stopped:'Stopped',starting:'Starting',compiling:'Compiling',running:'Running',ready:'Ready'},
  introTitle:'Code runs on your device',
  introPurpose:'The runner uses your device’s CPU and memory. Keeping it ready avoids restarting between lessons.',
  introPolicy:label=>`The runner stops after <span data-intro-minutes></span> minutes without a run. Use <strong>${label}</strong> in the header to change the time or free memory sooner. Your code and results are kept.`, // HTML
  introBack:'Back to lesson',introSettings:'Code runner',
  // The introduction's status line, one sentence for each phase of the runner.
  introStatus:{
    preparing:()=>'The code runner is starting. This does not run your program.',
    starting:'The code runner is starting. Your program runs next. The first start takes the longest.',
    building:'Building your program…',
    running:'Running your program…',
    done:'Done. Go back to the lesson to see the output.',
    'build-failed':'Your program did not build. Go back to the lesson to see why.',
    'program-failed':'Your program ran and ended with an error. Go back to the lesson to see it.',
    'timed-out':'Your program ran out of time and was stopped. Go back to the lesson to see why.',
    'no-compiler':'Your program was not built. The compiler is not available. Go back to the lesson to see why.',
    // The reply did not say how the run ended, so these claim no more than that.
    finished:'Finished. Go back to the lesson to see the result.',
    'run-failed':'The run ended with an error. Go back to the lesson to read it.',
    'start-failed':'The code runner could not start. Go back to the lesson to see why.',
    failed:'The code runner stopped before your program finished. Go back to the lesson to see why.',
    stopped:'Stopped. Your code is kept. Go back to the lesson to run it again.',
    prepared:'The runner is ready. Choose Back to lesson, then Run in an editor.',
  },
  introWarnings:'Use trusted code only. Keep secrets out of the guest.',introSources:'Source and licences',
  busyRestart:label=>`Wait for the code runner to finish, or use Stop run in ${label}, then try again.`,
  recoveryTitle:'Code runner files could not be loaded',
  // Completes "Reload …" and "Stay on …". A course says 'lesson' or its own word.
  recoveryPlace:'page',
};
const escape=value=>String(value).replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[char]));
// The introduction's status: which sentence to show and which mark goes with it.
// Every part comes from the runner's own state and from what the reply said,
// never from a timer. Without an outcome in the reply it says only "Finished".
export function introPhase(runner){
  if(runner.busy)return runner.state==='starting'||runner.job?.preparing?'starting':runner.state==='running'?'running':'building';
  return runner.outcome??'starting';
}
const phaseMark=phase=>['starting','building','running'].includes(phase)?'busy':['done','prepared'].includes(phase)?'ready':['stopped','finished'].includes(phase)?'neutral':'unavailable';
// Options of the introduction before introStatus. They have no effect now.
const oldIntroText=['introPreparing','introRunning','introReady','introAfterRun'];
const fileName=link=>new URL(link.href).pathname.split('/').at(-1);
// The links of the page's source block, for the introduction. A file link reads
// "label (file name)" when the course gives a label: in labels, by file name, or
// as data-label on its own link. Otherwise it keeps the link's own text. The
// shell never makes up a label, and never changes an address.
export function sourceLinks(block,labels={}){
  return [...block.querySelectorAll('a[href]')].filter(link=>!link.closest('[hidden]')).map(link=>
    ({href:link.getAttribute('href'),download:link.hasAttribute('download'),text:sourceText(link,labels)}));
}
// The words for one source link. Settings uses them too.
export function sourceText(link,labels={}){
  const file=fileName(link),label=(file&&Object.hasOwn(labels,file)?labels[file]:link.dataset.label)?.trim();
  const visible=link.textContent.trim().replace(/\s+/g,' ');
  return !label?visible:!file||label.includes(file)?label:`${label} (${file})`;
}
// One environment per reading window. Returns the window's runner (an existing
// one if already mounted), or null inside an embedded frame that must attach
// to its parent's runner instead.
export function mountCodeRunner({appId,createBackend,save=async()=>{},embedded=()=>false,globalName,
  headerTargets=['.site-nav','main>header'],editorSelector='#source',runLabel='Run',introVersion=1,keys,sources,
  stripParams,messages,timeoutMs,text:custom={}}={}) {
  if(typeof createBackend!=='function')throw new Error('mountCodeRunner needs createBackend.');
  const text={...defaultText,...custom,states:{...defaultText.states,...custom.states},names:{...defaultText.names,...custom.names},introStatus:{...defaultText.introStatus,...custom.introStatus}};
  const unused=oldIntroText.filter(name=>Object.hasOwn(custom,name));
  if(unused.length)console.warn(`mountCodeRunner ignores these text options: ${unused.join(', ')}. Use introStatus instead (platform/shell/README.md, "The first-start introduction").`);
  const {idle:idlePreference,intro:introPreference}=keys??preferenceKeys({appId,introVersion});
  const events={ready:`${appId}:runner-ready`,lessonChanged:`${appId}:lesson-changed`,beforeRestart:`${appId}:before-restart`};
  globalName??=appId.replace(/-([a-z0-9])/g,(_,c)=>c.toUpperCase())+'CodeRunner';
  let isEmbedded=false;try{isEmbedded=Boolean(embedded());}catch{}
  if(isEmbedded)return null;
  if(window[globalName])return window[globalName];
  // sources: true, or {block, labels}. The introduction then carries the links
  // of the page's own source block, closed by default. A page that asks for them
  // and has none must not start the environment without them. A course that has
  // them runs a guest, so the introduction also carries the two safety warnings.
  const sourceBlock=()=>document.querySelector(sources.block??'#source-and-licences');
  const listed=()=>{const block=sourceBlock();return block?sourceLinks(block,sources.labels):[];};
  if(sources&&!listed().length)throw new Error('mountCodeRunner found no links in the page’s source block.');
  // Without a place for the header control there would be no introduction, and
  // the learner would never see its warnings and links.
  const actions=headerTargets.map(selector=>document.querySelector(selector)).find(Boolean);
  if(sources&&!actions)throw new Error('mountCodeRunner found no header for its control, so the introduction with the source links and safety warnings could not show.');
  let minutes=idleMinutes(null);try{minutes=idleMinutes(localStorage.getItem(idlePreference));}catch{}
  const runner=new CodeRunner({idleMs:minutes*60_000,makeWorker:createBackend,messages,...(timeoutMs?{timeoutMs}:{})});runner.configure('',{});window[globalName]=runner;dispatchEvent(new Event(events.ready));
  if(actions) {
    const button=document.createElement('button');button.type='button';button.className='button';button.id='code-runner-open';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','code-runner-dialog');button.setAttribute('popovertarget','code-runner-dialog');button.setAttribute('aria-expanded','false');
    button.append(text.label);const status=document.createElement('span');status.id='code-runner-summary';status.className='runner-status-announcement';status.setAttribute('role','status');document.body.append(status);actions.prepend(button);
    const panel=document.createElement('section');panel.id='code-runner-dialog';panel.className='code-runner-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','code-runner-title');panel.setAttribute('popover','auto');
    const native='showPopover' in panel;if(!native)panel.hidden=true;
    panel.innerHTML=`<div class="runner-heading"><h2 id="code-runner-title">${escape(text.label)}</h2><button type="button" data-runner-close>${escape(text.close)}</button></div>
<p data-runner-status role="status"></p>
<dl class="runner-measures"><div><dt>${text.memoryLabel}</dt><dd data-runner-memory>0.0 MiB</dd></div><div><dt>${escape(text.timeLabel)}</dt><dd data-runner-time>No successful run yet</dd></div></dl>
<p class="runner-measure-note">${escape(text.measureNote)}</p>
<label class="runner-timeout" for="code-runner-timeout">${escape(text.keepReady)} <select id="code-runner-timeout" aria-describedby="runner-timeout-help">${idleChoices.map(value=>`<option value="${value}">${value} minutes</option>`).join('')}</select></label>
<p class="runner-setting-note" id="runner-timeout-help">${escape(text.timeoutHelp)}</p>
<div class="runner-actions"><button type="button" data-runner-start>${escape(text.start)}</button><button type="button" data-runner-stop>${escape(text.stopRun)}</button><button type="button" data-runner-free>${escape(text.free)}</button></div>
<p class="runner-setting-note">${escape(text.stopNote)}</p>`;
    panel.querySelectorAll('button').forEach(button=>button.classList.add('button'));document.body.append(panel);const timeout=panel.querySelector('select');let returnFocus=button,settingSaved=true;
    const opened=()=>native?panel.matches(':popover-open'):!panel.hidden;
    const fit=()=>{
      if(!opened())return;
      const anchor=button.getBoundingClientRect(),height=window.visualViewport?.height??innerHeight;
      // Under the control, but never off the screen: on a scrolled page the
      // control is above the top of the screen and the panel stays at the top.
      panel.style.top=Math.max(8,Math.min(anchor.bottom+8,height-panel.offsetHeight-8))+'px';
      panel.style.left=Math.max(8,Math.min(anchor.right-panel.offsetWidth,innerWidth-panel.offsetWidth-8))+'px';
    };
    const close=(restore=false)=>{
      if(opened()){if(native)panel.hidePopover();else panel.hidden=true;}
      button.setAttribute('aria-expanded','false');
      if(restore)(returnFocus?.isConnected&&!returnFocus.closest('[hidden]')?returnFocus:button).focus({preventScroll:true});
    };
    runner.openControls=()=>{
      if(opened())return;
      returnFocus=document.activeElement;
      if(returnFocus?.tagName==='IFRAME')try{returnFocus=returnFocus.contentDocument.activeElement;}catch{}
      if(native)panel.showPopover();else panel.hidden=false;
      button.setAttribute('aria-expanded','true');fit();panel.querySelector('[data-runner-close]').focus({preventScroll:true});
    };
    button.addEventListener('click',event=>{event.preventDefault();opened()?close(true):runner.openControls();});
    panel.querySelector('[data-runner-close]').addEventListener('click',()=>close(true));
    panel.addEventListener('toggle',()=>button.setAttribute('aria-expanded',String(opened())));
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&opened()){event.preventDefault();close(panel.contains(document.activeElement)||document.activeElement===document.body);}});
    document.addEventListener('pointerdown',event=>{if(!native&&opened()&&!panel.contains(event.target)&&!button.contains(event.target))close();});
    // Pointer events inside an editor iframe do not reach the parent popover.
    addEventListener('blur',()=>setTimeout(()=>{if(opened()&&document.activeElement?.tagName==='IFRAME')close();},0));
    addEventListener('resize',fit);addEventListener('scroll',fit,{passive:true});
    addEventListener(events.lessonChanged,()=>close());
    panel.querySelector('[data-runner-start]').addEventListener('click',()=>runner.start());
    panel.querySelector('[data-runner-stop]').addEventListener('click',()=>runner.release(runner.job?.preparing&&!runner.pending?text.startupStopped:runner.messages.runStopped));
    panel.querySelector('[data-runner-free]').addEventListener('click',()=>runner.release());
    timeout.addEventListener('change',()=>{
      const value=Number(timeout.value);if(!idleChoices.includes(value))return;
      settingSaved=true;try{localStorage.setItem(idlePreference,String(value));}catch{settingSaved=false;}
      runner.setIdleMinutes(value);
    });
    addEventListener('storage',event=>{if(event.key===idlePreference||event.key===null){settingSaved=true;runner.setIdleMinutes(idleMinutes(event.newValue));}});
    const intro=document.createElement('dialog');intro.id='code-runner-intro-dialog';intro.setAttribute('aria-labelledby','runner-intro-title');intro.setAttribute('aria-describedby',`runner-intro-status${sources?' runner-intro-warnings':''} runner-intro-purpose runner-intro-policy`);
    intro.innerHTML=`<h2 id="runner-intro-title" tabindex="-1" autofocus>${escape(text.introTitle)}</h2>
<div class="runner-intro-status" data-intro-phase="starting" data-intro-mark="busy"><span class="runner-intro-mark" aria-hidden="true"></span><p id="runner-intro-status" data-intro-status role="status"></p></div>${sources?`
<p id="runner-intro-warnings">${escape(text.introWarnings)}</p>`:''}
<p id="runner-intro-purpose">${escape(text.introPurpose)}</p>
<p id="runner-intro-policy">${text.introPolicy(escape(text.label))}</p>
<div class="runner-intro-foot"><div class="runner-actions"><button type="button" class="primary" data-intro-back>${escape(text.introBack)}</button><button type="button" data-intro-settings>${escape(text.introSettings)}</button></div>${sources?`
<details class="runner-intro-sources" data-intro-sources><summary>${escape(text.introSources)}</summary><ul></ul></details>`:''}</div>`;
    intro.querySelectorAll('button').forEach(button=>button.classList.add('button'));document.body.append(intro);let introJob=null,introReplaced=false,introAcknowledged=false,introPreparation=false,introReturnFocus=button;
    const introPanel=intro.querySelector('.runner-intro-status'),introMark=intro.querySelector('.runner-intro-mark');
    // The list is complete in the page from the start, whether the panel is
    // open or closed, and is read again when the introduction opens.
    const fillSources=()=>{if(!sources)return;const links=listed();if(!links.length)return;
      intro.querySelector('[data-intro-sources] ul').replaceChildren(...links.map(({href,download,text})=>{
        const item=document.createElement('li'),link=document.createElement('a');
        link.setAttribute('href',href);if(download)link.setAttribute('download','');link.textContent=text;item.append(link);return item;
      }));};
    fillSources();
    // The status and the buttons stay in view while the text scrolls, but only
    // where both fit with room for text between them. Measured, because the
    // learner's text size decides it and no media query can see that.
    // The order is settled when the dialog opens, and again only when the
    // screen or the text size changes: a shorter or longer status never moves
    // the text a learner is reading.
    let introShape='';
    const fitIntro=()=>{
      if(!intro.open)return;
      const heading=intro.querySelector('h2'),shape=[innerWidth,innerHeight,getComputedStyle(heading).fontSize].join();
      const settle=shape!==introShape;introShape=shape;
      if(settle)for(const name of ['compact','warnings-first','text-last'])intro.removeAttribute('data-intro-'+name);
      const room=intro.clientHeight,foot=intro.querySelector('.runner-intro-foot'),warnings=intro.querySelector('#runner-intro-warnings');
      const measure=()=>({status:introPanel.offsetHeight,above:heading.offsetHeight+40,said:warnings?warnings.offsetHeight+16:0});
      let {status,above,said}=measure();
      // The warnings are in view when the dialog opens, at any text size. First
      // the space around the text gives way, then they go above the status.
      if(settle&&above+status+said+16>room){
        intro.toggleAttribute('data-intro-compact',true);({status,above,said}=measure());
        if(above+status+said+16>room)intro.toggleAttribute('data-intro-warnings-first',Boolean(warnings));
      }
      intro.toggleAttribute('data-intro-status-fixed',status<=room*0.7);
      const open=foot.querySelector('details[open]'),fits=above+status+said+foot.offsetHeight+48<=room;
      intro.toggleAttribute('data-intro-foot-fixed',!open&&fits);
      // With large text the buttons and the source line cannot stay in view.
      // Then the two paragraphs of plain text come after them, so that they
      // start higher. Opening the list does not change the order.
      if(settle&&!open)intro.toggleAttribute('data-intro-text-last',!fits);
      intro.style.scrollPaddingTop=status+8+'px';
    };
    const introSize=new ResizeObserver(fitIntro);
    for(const part of [intro,introPanel,intro.querySelector('.runner-intro-foot')])introSize.observe(part);
    try{introAcknowledged=localStorage.getItem(introPreference)==='1';}catch{}
    // Only the learner's own dismissal counts as seen. When the recovery dialog
    // takes its place after a failed start, it shows again at the next start.
    const acknowledgeIntro=()=>{introAcknowledged=true;try{localStorage.setItem(introPreference,'1');}catch{}};
    const dismissIntro=(settings=false)=>{
      acknowledgeIntro();
      intro.close();
      if(settings){button.focus({preventScroll:true});runner.openControls();}
      else (introReturnFocus?.isConnected?introReturnFocus:button).focus({preventScroll:true});
    };
    intro.querySelector('[data-intro-back]').addEventListener('click',()=>dismissIntro());
    intro.querySelector('[data-intro-settings]').addEventListener('click',()=>dismissIntro(true));
    intro.addEventListener('keydown',event=>{
      if(event.key!=='Tab'||event.altKey||event.ctrlKey||event.metaKey)return;
      // Back to lesson, Code runner, then the source line and, when it is
      // open, its links. The links of a closed panel are not stops.
      const stops=[...intro.querySelectorAll('button,summary,a[href]')].filter(node=>node.matches('summary')||!node.closest('details:not([open])'));
      const first=stops[0],last=stops.at(-1),active=document.activeElement;
      if(event.shiftKey&&(active===first||active===intro.querySelector('h2'))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&active===last){event.preventDefault();first.focus();}
    });
    intro.addEventListener('cancel',event=>{event.preventDefault();dismissIntro();});
    // A browser may close it without a cancel event, for example on a second Back.
    intro.addEventListener('close',()=>{if(introReplaced)introReplaced=false;else if(!introAcknowledged)acknowledgeIntro();});
    const recovery=mountRuntimeRecovery({save,runLabel,title:text.recoveryTitle,place:text.recoveryPlace,...(stripParams?{stripParams}:{}),beforeOpen:()=>{
      let target=intro.open?introReturnFocus:document.activeElement;
      if(target?.tagName==='IFRAME')try{target=target.contentDocument.activeElement;}catch{}
      if(intro.open){introReplaced=true;intro.close();}close();return target?.isConnected?target:button;
    }});
    runner.showRuntimeRecovery=recovery.open;runner.reloadLesson=recovery.reload;
    runner.addEventListener('runtime-load-error',()=>recovery.open());
    addEventListener(events.lessonChanged,()=>recovery.close(false));
    const names=text.names;
    const put=(element,value)=>{if(element.textContent!==value)element.textContent=value;};
    const render=()=>{
      const focused=document.activeElement;
      const availability=runner.availability;
      const label={neutral:text.states.neutral,busy:runner.state==='starting'?text.states.starting:text.states.busy,ready:text.states.ready,unavailable:text.states.unavailable}[availability];
      if(button.dataset.state!==runner.state)button.dataset.state=runner.state;
      if(button.dataset.runnerAvailability!==availability)button.dataset.runnerAvailability=availability;
      if(button.getAttribute('aria-label')!==text.label+': '+label)button.setAttribute('aria-label',text.label+': '+label);
      if(button.title!==text.label+': '+label)button.title=text.label+': '+label;
      const progress=(runner.job?.lesson||runner.job?.waiting) && runner.reason;
      put(status,text.label+': '+(progress||label));
      put(panel.querySelector('[data-runner-status]'),runner.reason||names[runner.state]+'…');
      put(panel.querySelector('[data-runner-memory]'),wasmSize(runner.wasmBytes));
      put(panel.querySelector('[data-runner-time]'),elapsedTime(runner.lastRunMs));
      timeout.value=String(runner.idleMs/60_000);
      put(panel.querySelector('#runner-timeout-help'),settingSaved?text.timeoutHelp:text.timeoutUnsaved);
      panel.querySelector('[data-runner-start]').hidden=runner.state!=='stopped';
      panel.querySelector('[data-runner-start]').disabled=!runner.config;
      panel.querySelector('[data-runner-stop]').hidden=!runner.busy;
      panel.querySelector('[data-runner-stop]').textContent=runner.job?.preparing&&!runner.pending?text.stopStartup:text.stopRun;
      panel.querySelector('[data-runner-free]').hidden=runner.state!=='ready';
      // An action that hides itself, such as Start code runner, passes the focus
      // to the next action or Close. It never falls to the page behind.
      if(opened()&&panel.contains(focused)&&focused.closest('[hidden]'))
        (panel.querySelector('.runner-actions button:not([hidden],:disabled)')??panel.querySelector('[data-runner-close]')).focus({preventScroll:true});
      put(intro.querySelector('[data-intro-minutes]'),String(runner.idleMs/60_000));
      const phase=introPhase(runner),phases=text.introStatus;
      // A header start has no lesson message to point to, so it gives the reason here.
      const sentence=phase==='starting'?progress||(runner.job?.preparing&&!runner.pending?phases.preparing(runner.job.mode):phases.starting)
        :introPreparation&&['start-failed','failed','stopped'].includes(phase)?runner.reason:phases[phase];
      if(introPanel.dataset.introPhase!==phase||!introMark.firstChild){introPanel.dataset.introPhase=phase;introPanel.dataset.introMark=phaseMark(phase);introMark.innerHTML=badgeGlyph[phaseMark(phase)];}
      put(intro.querySelector('[data-intro-status]'),sentence);
      // A quiet start, which the course made by itself, and a lesson's own preparation
      // after it wait for the learner's first run.
      if(runner.job&&(!(runner.job.quiet||runner.job.background)||runner.pending)&&!introAcknowledged&&!intro.open&&runner.job!==introJob&&!document.querySelector('#runtime-recovery-dialog[open]')){
        // Another open tab may have acknowledged the introduction since this one loaded.
        try{introAcknowledged=localStorage.getItem(introPreference)==='1';}catch{}
        if(introAcknowledged){fit();return;}
        introJob=runner.job;introPreparation=Boolean(runner.job.preparing)&&!runner.pending;introReturnFocus=document.activeElement;
        if(introReturnFocus===document.body||panel.contains(introReturnFocus))introReturnFocus=button;
        if(introReturnFocus?.tagName==='IFRAME')try{introReturnFocus=introReturnFocus.contentDocument.querySelector(editorSelector)??button;}catch{introReturnFocus=button;}
        close();fillSources();intro.showModal();fitIntro();
      }
      fit();
    };
    runner.addEventListener('change',render);render();
  }
  addEventListener('focus',()=>runner.checkIdle());document.addEventListener('visibilitychange',()=>runner.checkIdle());
  addEventListener('pagehide',()=>runner.release());
  addEventListener(events.beforeRestart,event=>{if(runner.busy)event.detail.reason=text.busyRestart(text.label);});
  return runner;
}
