// Copyright © 2026 Christopher Snow.
import {defaultIdleMinutes,idleChoices} from './code-runner-settings.mjs';
// Learner-facing lifecycle text. A course replaces any entry through the messages option.
export const defaultMessages={
  idle:'Click Run in a lesson to start the code runner automatically.',
  startFailed:error=>'The code runner could not start. '+String(error).slice(0,400)+' Try Run in the editor.',
  waiting:'Waiting for the code runner to start…',
  busy:'Another compile or run is in progress. Wait for it to finish, then try again.',
  idleStopped:minutes=>`Stopped after ${minutes} minutes without a run. Your code and results are kept.`,
  released:'Memory released. Run starts the code runner again.',
  runStopped:'Run stopped. Your code and previous results are kept.',
  failed:'The code runner stopped. Run starts it again.',
  prepared:()=>'Ready to compile and run your code.',
  ready:'Ready for another run.',
  crashed:'The code runner stopped unexpectedly. Run starts it again.',
  crashError:'The code runner stopped unexpectedly.',
  timeLimit:'The code runner stopped after the time limit.',
  timedOut:seconds=>`The run timed out after ${seconds} seconds. Your code and previous results are kept.`,
  startTimedOut:seconds=>`The code runner could not finish starting within ${seconds} seconds. Your code and previous results are kept.`,
  cannotStart:'The code runner could not start. Run tries again.',
};
// What a course's final reply may say in its outcome field: how the build or run
// really ended. Only 'done' is a success. Anything the reply leaves out, the
// shell does not guess (README, "How a run ended").
export const replyOutcomes=['done','program-failed','timed-out','build-failed','no-compiler','stopped'];
// The outcome of a final reply that did not end the environment. Without a
// usable outcome it is 'finished', which claims nothing, or the plain failure
// that compileError or error already tells. 'done' never overrides those two.
export function replyOutcome(reply) {
  const given=reply.outcome,known=replyOutcomes.includes(given);
  if(given!==undefined&&!known)console.warn(`The code runner ignored an unknown reply outcome: ${String(given)}. Use one of ${replyOutcomes.join(', ')}.`);
  if(known&&!(given==='done'&&(reply.compileError||reply.error)))return given;
  return reply.compileError?'build-failed':reply.error?'run-failed':'finished';
}
// One cancellable toolchain per reading window. Program state belongs to each run.
// createBackend (alias makeWorker) returns a Worker or any object with the same
// port interface: postMessage(data), terminate(), onmessage, onerror (see backends.mjs).
export class CodeRunner extends EventTarget {
  constructor({createBackend, makeWorker = createBackend ?? (text => {
    const url = URL.createObjectURL(new Blob([text], {type:'text/javascript'}));
    try { return new Worker(url); } finally { URL.revokeObjectURL(url); }
  }), idleMs = defaultIdleMinutes*60_000, timeoutMs = 90_000, now = Date.now, later = (fn,ms) => setTimeout(fn,ms), cancel = timer => clearTimeout(timer), messages = {}} = {}) {
    super(); Object.assign(this,{makeWorker,idleMs,timeoutMs,now,later,cancel,messages:{...defaultMessages,...messages}});
    this.state='stopped'; this.failed=false; this.reason=this.messages.idle; this.boots=0;this.wasmBytes=0;this.lastRunMs=null;this.completedRuns=0;this.outcome=null;
  }
  get busy() { return ['starting','compiling','running'].includes(this.state); }
  // Availability is separate from execution detail. A released worker has to
  // initialise again; only an actual infrastructure failure is unavailable.
  get availability() {
    return this.busy?'busy':this.state==='ready'?'ready':this.failed?'unavailable':'neutral';
  }
  // How the last start or run ended, null while one is in progress:
  // 'prepared' (a start without a run), one of replyOutcomes, 'finished' or
  // 'run-failed' (the reply did not say more), 'start-failed' (before the
  // program could run), 'failed' (the environment ended first) or 'stopped'.
  // It is as true as the reply: only the course knows how its program ended.
  #settle(reply,job) { this.outcome=job.preparing?'prepared':replyOutcome(reply); }
  configure(text,data) { this.config={text,data}; this.notify(); }
  notify() { this.dispatchEvent(new Event('change')); }
  set(state,reason='') { this.state=state; this.reason=reason; this.notify(); }
  setIdleMinutes(minutes) {
    if(!idleChoices.includes(minutes))throw new Error('Choose 5, 15, 30 or 60 minutes.');
    this.idleMs=minutes*60_000;
    if(this.worker&&!this.busy)this.scheduleIdle();
    this.notify();
  }
  touch() { this.idleSince=this.now();this.scheduleIdle(); }
  scheduleIdle() {
    this.cancel(this.idleTimer);
    if(!this.worker||this.busy||this.idleSince==null)return;
    this.deadline=this.idleSince+this.idleMs;
    if(this.now()>=this.deadline)this.checkIdle();
    else this.idleTimer=this.later(()=>this.checkIdle(),this.deadline-this.now());
  }
  checkIdle() {
    if(this.worker&&!this.busy&&this.idleSince!=null) {
      if(this.now()>=this.idleSince+this.idleMs)
        this.release(this.messages.idleStopped(this.idleMs/60_000));
      else this.scheduleIdle();
    }
  }
  measure(bytes) { this.wasmBytes=Number.isSafeInteger(bytes)&&bytes>=0?bytes:null; }

  release(reason=this.messages.released, {failed=false}={}) {
    this.cancel(this.runTimer); this.cancel(this.idleTimer);this.followUp=false;
    const job=this.job,pending=this.pending,worker=this.worker;
    // Releasing an idle runner keeps the outcome of the last run. A start
    // without a run is different: the environment is no longer ready.
    if(job||pending||this.outcome==='prepared')this.outcome=failed?this.#failure(job):'stopped';
    this.job=null;this.pending=null;this.worker=null;
    this.deadline=0;this.idleSince=null;this.wasmBytes=0;
    // Detach identity before terminate, which can synchronously report errors.
    try { worker?.terminate(); } catch { /* The port is already detached. */ }
    this.failed=failed;this.set('stopped',reason);
    job?.emit({cancelled:true,stage:reason});pending?.emit({cancelled:true,stage:reason});
  }
  detach(client) { if(this.job?.client===client||this.pending?.client===client) this.release(this.messages.runStopped); }
  // Select a trusted course recipe. Navigation alone never boots a machine.
  // While busy, remember only the latest selection. A queued Run takes priority.
  prepareLesson(id) {
    if(id!==null && (typeof id!=='string'||!/^[a-z0-9][a-z0-9._-]{0,95}$/.test(id)))
      throw new TypeError('Invalid preparation id.');
    this.lesson=id;
    this.followUp=false;
    // Suspended tabs may resume before their expired idle timer fires.
    if(this.worker&&!this.busy)this.checkIdle();
    if(!id||!this.worker)return;
    if(this.busy){
      this.followUp=id!==(this.pending?this.pending.lesson:this.job?.lesson);
    }else this.#prepare(true);
  }
  // quiet: the course starts the environment by itself while the learner reads
  // ("Start while the learner reads"). The first-start introduction then waits
  // for the learner's first run. A start from the header is never quiet.
  start({quiet=false}={}) { this.#prepare(false,quiet===true); }
  #prepare(background,quiet=false) {
    if(!this.config||this.busy)return;
    const data=this.lesson?{type:'prepare'}:{...this.config.data,type:'prepare'};
    this.#submit(null,this.config.text,data,reply=>{
      if(reply.error){this.reason=this.messages.startFailed(reply.error);this.notify();}
    },this.now(),this.lesson,background,quiet);
  }
  execute(client,text,data,emit,requestedAt=this.now()) {
    if(!this.busy)this.checkIdle();
    this.#submit(client,text,data,emit,requestedAt,this.lesson,false);
  }
  #failure(job) { return this.state==='starting'||job?.preparing?'start-failed':'failed'; }
  #limit() {
    const current=this.job;
    this.cancel(this.runTimer);
    this.runTimer=this.later(()=>{
      if(this.job!==current)return;
      const job=this.job,pending=this.pending;const failed=this.state==='starting'||job?.preparing===true;this.outcome=this.#failure(job);this.job=null;this.pending=null;this.release(this.messages.timeLimit,{failed});
      job?.emit({error:this.messages.timedOut(this.timeoutMs/1000)});pending?.emit({error:this.messages.startTimedOut(this.timeoutMs/1000)});
    },this.timeoutMs);
  }
  #submit(client,text,data,emit,requestedAt,lesson,background,quiet=false) {
    if(this.job?.preparing&&!this.pending&&data.type!=='prepare') {
      this.pending={client,text,data,emit,requestedAt,lesson};this.followUp=false;emit({stage:this.messages.waiting,phase:'starting'});this.notify();return;
    }
    if(this.busy) { emit({error:this.messages.busy}); return; }
    if(!background && (!lesson||data.type!=='prepare'))this.config={text,data};
    this.cancel(this.idleTimer); this.deadline=0;
    const current=this.job={client,emit,requestedAt,lesson,background,quiet,preparing:data.type==='prepare',runId:data.runId,mode:data.mode};
    try {
      if(!this.worker) {
        const worker=this.makeWorker(text);this.worker=worker;this.boots++;
        worker.onmessage=({data:reply})=>{
          if(this.worker!==worker)return;
          if(reply.telemetry){this.measure(reply.telemetry.wasmBytes);this.notify();return;}
          if(!this.job)return;
          if(reply.traceEvent||reply.traceOverflow){
            if(!this.job.preparing&&reply.runId===this.job.runId)this.job.emit(reply);
            return;
          }
          if(Object.hasOwn(reply,'wasmBytes'))this.measure(reply.wasmBytes);
          if(reply.stage) {
            const active=this.job,waiting=this.pending;
            // While an earlier start is being stopped, this run has not begun:
            // its time limit starts again after that, and the panel says so.
            if(reply.waiting||active.waiting)this.#limit();
            active.waiting=reply.waiting===true;
            this.set(reply.phase??(reply.stage.startsWith('Loading')?'starting':reply.stage.startsWith('Running')?'running':'compiling'),this.job.lesson||reply.waiting?reply.stage:'');
            if(this.job===active)active.emit(reply);
            if(waiting&&this.pending===waiting)waiting.emit(reply);
            return;
          }
          const job=this.job,pending=this.pending;this.job=null;this.pending=null;this.cancel(this.runTimer);
          if(reply.error&&!reply.programError) {
            this.outcome=this.#failure(job);
            this.release(this.messages.failed,{failed:true});
            job.emit(reply);pending?.emit(reply);
            // A quiet start that fails opens no dialog: the next Run tries again and shows it.
            if(reply.runtimeLoad&&!(job.quiet&&!pending))this.dispatchEvent(new CustomEvent('runtime-load-error',{detail:reply}));return;
          }
          this.#settle(reply,job);
          if(!job.preparing&&!reply.compileError&&!reply.error&&!['build-failed','no-compiler','stopped'].includes(this.outcome)){
            // A failed program keeps the last successful time (SE-21). 'finished'
            // is a course that does not say how its runs end.
            if(['done','finished'].includes(this.outcome))this.lastRunMs=Math.max(0,this.now()-job.requestedAt);
            this.completedRuns++;
          }
          // A queued Run owns the next turn. A Ready notification here could
          // start competing navigation work before that Run claims the VM.
          if(pending){
            this.state='ready';
            this.#submit(pending.client,pending.text,pending.data,pending.emit,pending.requestedAt,pending.lesson,false);
            job.emit(reply);
            return;
          }
          // Publish readiness only after arming the correct deadline. A
          // synchronous change listener may navigate or start the next job.
          this.state='ready';
          this.reason=job.preparing?this.messages.prepared(job.mode):this.messages.ready;
          if(job.background)this.scheduleIdle();else this.touch();
          if(this.worker===worker)this.notify();
          job.emit(reply);
          if(this.followUp && this.worker===worker && !this.busy){
            this.followUp=false;
            this.#prepare(true);
          }
        };
        worker.onerror=event=>{
          if(this.worker!==worker)return;
          const runtimeLoad=this.state==='starting'||this.job?.preparing===true;
          const job=this.job,pending=this.pending;if(job)this.outcome=this.#failure(job);this.job=null;this.pending=null;this.release(this.messages.crashed,{failed:true});
          const failure={error:event.message||this.messages.crashError,runtimeLoad};
          job?.emit(failure);pending?.emit(failure);
          if(runtimeLoad&&!(job?.quiet&&!pending))this.dispatchEvent(new CustomEvent('runtime-load-error',{detail:failure}));
        };
      }
      this.failed=false;this.outcome=null;this.set(this.state==='stopped'?'starting':'compiling');
      if(this.job!==current)return;
      this.#limit();
      if(lesson)this.worker.postLesson(data,lesson);
      else this.worker.postMessage(data);
    } catch(error) {
      const job=this.job;this.outcome='start-failed';this.job=null;this.release(this.messages.cannotStart,{failed:true});
      job?.emit({error:String(error.message??error)});
    }
  }
}
