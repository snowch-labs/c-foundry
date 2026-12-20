// Copyright © 2026 Christopher Snow.
import {CodeRunner} from './code-runner.mjs';
import {mountRuntimeRecovery} from './runtime-recovery.mjs';
import {idleChoices,idleMinutes,preferenceKeys,wasmSize,elapsedTime} from './code-runner-settings.mjs';
// Learner-facing panel and introduction text. Entries marked HTML are inserted as markup.
export const defaultText={
  label:'Code runner',
  memoryLabel:'<abbr title="WebAssembly">WASM</abbr> memory allocated', // HTML
  timeLabel:'Last browser compile and run',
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
  introBack:'Back to lesson',introSettings:'Runner settings',
  introPreparing:()=>'Preparing the tools. This does not run your program.',
  introRunning:'Your run continues while this dialog is open.',
  introReady:'The runner is ready. Choose Back to lesson, then Run in an editor.',
  introAfterRun:'Return to the lesson to inspect the result or execution message.',
  busyRestart:label=>`Wait for the code runner to finish, or use Stop run in ${label}, then try again.`,
  recoveryTitle:'Code runner files could not be loaded',
};
const escape=value=>String(value).replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[char]));
// One environment per reading window. Returns the window's runner (an existing
// one if already mounted), or null inside an embedded frame that must attach
// to its parent's runner instead.
export function mountCodeRunner({appId,createBackend,save=async()=>{},embedded=()=>false,globalName,
  headerTargets=['.site-nav','main>header'],editorSelector='#source',runLabel='Run',introVersion=1,keys,
  stripParams,messages,timeoutMs,text:custom={}}={}) {
  if(typeof createBackend!=='function')throw new Error('mountCodeRunner needs createBackend.');
  const text={...defaultText,...custom,states:{...defaultText.states,...custom.states},names:{...defaultText.names,...custom.names}};
  const {idle:idlePreference,intro:introPreference}=keys??preferenceKeys({appId,introVersion});
  const events={ready:`${appId}:runner-ready`,lessonChanged:`${appId}:lesson-changed`,beforeRestart:`${appId}:before-restart`};
  globalName??=appId.replace(/-([a-z0-9])/g,(_,c)=>c.toUpperCase())+'CodeRunner';
  let isEmbedded=false;try{isEmbedded=Boolean(embedded());}catch{}
  if(isEmbedded)return null;
  if(window[globalName])return window[globalName];
  let minutes=idleMinutes(null);try{minutes=idleMinutes(localStorage.getItem(idlePreference));}catch{}
  const runner=new CodeRunner({idleMs:minutes*60_000,makeWorker:createBackend,messages,...(timeoutMs?{timeoutMs}:{})});runner.configure('',{});window[globalName]=runner;dispatchEvent(new Event(events.ready));
  const actions=headerTargets.map(selector=>document.querySelector(selector)).find(Boolean);
  if(actions) {
    const button=document.createElement('button');button.type='button';button.className='button';button.id='code-runner-open';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','code-runner-dialog');button.setAttribute('popovertarget','code-runner-dialog');button.setAttribute('aria-expanded','false');
    button.append(text.label);const status=document.createElement('span');status.id='code-runner-summary';status.className='runner-status-announcement';status.setAttribute('role','status');document.body.append(status);actions.prepend(button);
    const panel=document.createElement('section');panel.id='code-runner-dialog';panel.className='code-runner-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','code-runner-title');panel.setAttribute('popover','auto');
    const native='showPopover' in panel;if(!native)panel.hidden=true;
    panel.innerHTML=`<div class="runner-heading"><h2 id="code-runner-title">${escape(text.label)}</h2><button type="button" data-runner-close>${escape(text.close)}</button></div>
<p data-runner-status role="status"></p>
<dl class="runner-measures"><div><dt>${text.memoryLabel}</dt><dd data-runner-memory>0.0 MiB</dd></div><div><dt>${escape(text.timeLabel)}</dt><dd data-runner-time>No completed run</dd></div></dl>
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
      panel.style.top=Math.min(anchor.bottom+8,Math.max(8,height-panel.offsetHeight-8))+'px';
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
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&opened()){event.preventDefault();close(panel.contains(document.activeElement));}});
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
    const intro=document.createElement('dialog');intro.id='code-runner-intro-dialog';intro.setAttribute('aria-labelledby','runner-intro-title');intro.setAttribute('aria-describedby','runner-intro-purpose runner-intro-policy');
    intro.innerHTML=`<h2 id="runner-intro-title" tabindex="-1" autofocus>${escape(text.introTitle)}</h2>
<p id="runner-intro-purpose">${escape(text.introPurpose)}</p>
<p id="runner-intro-policy">${text.introPolicy(escape(text.label))}</p>
<p class="runner-setting-note" data-intro-status role="status"></p>
<div class="runner-actions"><button type="button" class="primary" data-intro-back>${escape(text.introBack)}</button><button type="button" data-intro-settings>${escape(text.introSettings)}</button></div>`;
    intro.querySelectorAll('button').forEach(button=>button.classList.add('button'));document.body.append(intro);let introShown=false,introAcknowledged=false,introPreparation=false,introReturnFocus=button;
    try{introAcknowledged=localStorage.getItem(introPreference)==='1';}catch{}
    const dismissIntro=(settings=false)=>{
      introAcknowledged=true;try{localStorage.setItem(introPreference,'1');}catch{}
      intro.close();
      if(settings){button.focus({preventScroll:true});runner.openControls();}
      else (introReturnFocus?.isConnected?introReturnFocus:button).focus({preventScroll:true});
    };
    intro.querySelector('[data-intro-back]').addEventListener('click',()=>dismissIntro());
    intro.querySelector('[data-intro-settings]').addEventListener('click',()=>dismissIntro(true));
    intro.addEventListener('keydown',event=>{
      if(event.key!=='Tab'||event.altKey||event.ctrlKey||event.metaKey)return;
      const first=intro.querySelector('[data-intro-back]'),last=intro.querySelector('[data-intro-settings]'),active=document.activeElement;
      if(event.shiftKey&&(active===first||active===intro.querySelector('h2'))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&active===last){event.preventDefault();first.focus();}
    });
    intro.addEventListener('cancel',event=>{event.preventDefault();dismissIntro();});
    const recovery=mountRuntimeRecovery({save,runLabel,title:text.recoveryTitle,...(stripParams?{stripParams}:{}),beforeOpen:()=>{
      let target=intro.open?introReturnFocus:document.activeElement;
      if(target?.tagName==='IFRAME')try{target=target.contentDocument.activeElement;}catch{}
      if(intro.open)intro.close();close();return target?.isConnected?target:button;
    }});
    runner.showRuntimeRecovery=recovery.open;runner.reloadLesson=recovery.reload;
    runner.addEventListener('runtime-load-error',()=>recovery.open());
    addEventListener(events.lessonChanged,()=>recovery.close(false));
    const names=text.names;
    const put=(element,value)=>{if(element.textContent!==value)element.textContent=value;};
    const render=()=>{
      const availability=runner.availability;
      const label={neutral:text.states.neutral,busy:runner.state==='starting'?text.states.starting:text.states.busy,ready:text.states.ready,unavailable:text.states.unavailable}[availability];
      if(button.dataset.state!==runner.state)button.dataset.state=runner.state;
      if(button.dataset.runnerAvailability!==availability)button.dataset.runnerAvailability=availability;
      if(button.getAttribute('aria-label')!==text.label+': '+label)button.setAttribute('aria-label',text.label+': '+label);
      if(button.title!==text.label+': '+label)button.title=text.label+': '+label;
      const progress=runner.job?.lesson && runner.reason;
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
      put(intro.querySelector('[data-intro-minutes]'),String(runner.idleMs/60_000));
      const introStatus=runner.busy
        ? runner.job?.preparing&&!runner.pending?text.introPreparing(runner.job.mode):text.introRunning
        : introPreparation&&!runner.completedRuns
          ? runner.state==='ready'?text.introReady:runner.reason
          : text.introAfterRun;
      put(intro.querySelector('[data-intro-status]'),progress||introStatus);
      if(runner.job&&!introAcknowledged&&!introShown){
        // Another open tab may have acknowledged the introduction since this one loaded.
        try{introAcknowledged=localStorage.getItem(introPreference)==='1';}catch{}
        if(introAcknowledged){fit();return;}
        introShown=true;introPreparation=Boolean(runner.job.preparing);introReturnFocus=document.activeElement;
        if(introReturnFocus===document.body||panel.contains(introReturnFocus))introReturnFocus=button;
        if(introReturnFocus?.tagName==='IFRAME')try{introReturnFocus=introReturnFocus.contentDocument.querySelector(editorSelector)??button;}catch{introReturnFocus=button;}
        close();intro.showModal();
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
