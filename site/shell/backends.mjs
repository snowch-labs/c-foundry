// Copyright © 2026 Christopher Snow.
// Backend factories for CodeRunner. A factory returns a "port": an object with
// postMessage(data), terminate(), and the handlers onmessage({data}) and
// onerror({message}) that CodeRunner assigns. A dedicated Worker is a port.

// A module worker that implements the run protocol (for example the GPU
// device's run-worker.mjs). CodeRunner posts each message unchanged.
export function workerBackend(url, options = {type: 'module'}) {
  return () => new Worker(url, options);
}

const defaultStages = {
  booting: 'Starting the machine…',
  restoring: 'Restoring the machine…',
  running: 'Running…',
  preparing: 'Preparing lesson files…',
  checking: 'Checking lesson files…',
};

// Adapts an emulated machine to the port interface. createMachine() returns:
//   boot(context) -> Promise         cold start; resolve when exec can run
//   restore(context) -> Promise      optional; used instead of boot when present
//   exec(request, context) -> Promise<result>
//   destroy()                        release the machine; called at most once
//   memoryBytes() -> number|null     optional; current allocation in bytes
// context = {signal, stage(text, phase), telemetry(), crash(error)}. signal
// aborts when the environment is stopped. stage reports progress text.
// telemetry reports a new memoryBytes() outside a reply. crash reports a failure
// that happens outside a request (the machine died while idle).
// exec resolves with the final reply fields (stdout, error, programError, ...).
// A rejection is an infrastructure failure, not a program error: CodeRunner
// then stops the environment and the next run starts a fresh machine.
export function machineBackend(createMachine, {stages = {}} = {}) {
  const text = {...defaultStages, ...stages};
  return () => new MachinePort(createMachine, text);
}

class MachinePort {
  constructor(createMachine, text) {
    this.createMachine = createMachine;
    this.text = text;
    this.controller = new AbortController();
    this.queue = Promise.resolve();
    this.machine = null;
    this.started = null;
    this.destroyed = false;
    this.onmessage = null;
    this.onerror = null;
  }
  get context() {
    return {
      signal: this.controller.signal,
      // waiting: an earlier start is being stopped, so this run has not begun.
      stage: (stage, phase, {waiting = false} = {}) => this.post({stage, phase: phase ?? 'running',
        ...(waiting ? {waiting: true} : {}), wasmBytes: this.memory()}),
      telemetry: () => this.post({telemetry: {wasmBytes: this.memory()}}),
      crash: error => { if (!this.controller.signal.aborted) this.onerror?.({message: String(error?.message ?? error)}); },
    };
  }
  post(reply) {
    // Nothing reaches CodeRunner after terminate(); it also checks identity.
    if (!this.controller.signal.aborted) this.onmessage?.({data: reply});
  }
  memory() {
    try {
      const bytes = this.machine?.memoryBytes?.();
      return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
    } catch { return null; }
  }
  start() {
    if (this.started) return this.started;
    this.started = (async () => {
      this.machine = await this.createMachine();
      if (this.controller.signal.aborted) { this.destroy(); return; }
      const restoring = typeof this.machine.restore === 'function';
      this.post({stage: restoring ? this.text.restoring : this.text.booting, phase: 'starting', wasmBytes: this.memory()});
      this.controller.signal.throwIfAborted();
      await (restoring ? this.machine.restore(this.context) : this.machine.boot(this.context));
      this.booted = true;
    })();
    return this.started;
  }
  // One replaceable installation per machine. Keep its receipt outside
  // guest storage. No editor data or commands cross this interface.
  async ensureLesson(id) {
    const plan = this.machine.preparation;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,95}$/.test(id)) {
      throw new TypeError('Invalid preparation id.');
    }
    if (!plan) throw new Error('This machine cannot prepare lessons.');
    const context = this.context;
    const {signal, stage} = context;
    const fingerprint = async () => {
      signal.throwIfAborted();
      const key = await plan.fingerprint(id, context);
      signal.throwIfAborted();
      if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) {
        throw new Error('Expected a SHA-256 lesson fingerprint.');
      }
      return key;
    };
    const verify = async receipt => {
      stage(this.text.checking, 'starting');
      signal.throwIfAborted();
      const valid = await plan.verify(id, receipt, context);
      signal.throwIfAborted();
      if (typeof valid !== 'boolean') throw new Error('Invalid lesson verification result.');
      return valid;
    };
    const key = await fingerprint();
    if (this.installed?.id === id && this.installed.key === key) {
      const valid = await verify(this.installed.receipt);
      // Verification can yield to another guest task. A changed recipe must
      // never run or rebuild on the strength of the earlier fingerprint.
      if (await fingerprint() !== key) throw new Error('Lesson inputs changed during verification.');
      if (valid) return;
    }

    this.installed = null;
    stage(this.text.preparing, 'starting');
    signal.throwIfAborted();
    const receipt = await plan.build(id, context);
    signal.throwIfAborted();
    if (receipt == null || !await verify(receipt) || await fingerprint() !== key) {
      throw new Error('Lesson files changed or failed verification.');
    }
    this.installed = {id, key, receipt};
  }
  postMessage(data) {
    this.postLesson(data, null);
  }
  postLesson(data, id) {
    // The route owns the recipe. Snapshot the envelope before the first
    // microtask, even on a plain route. Do not change the Worker protocol.
    const request = {...data};
    if (id == null) delete request.preparationId;
    else request.preparationId = id;
    this.queue = this.queue.then(() => this.handle(request));
  }
  async handle(data) {
    if (this.controller.signal.aborted) return;
    const {type, runId} = data ?? {};
    try {
      await this.start();
      if (!this.controller.signal.aborted && data?.preparationId != null) {
        await this.ensureLesson(data.preparationId);
      }
    } catch (error) {
      // A start failure offers the reload dialog unless the error says a
      // reload cannot fix it (error.reload === false).
      this.post({error: String(error?.message ?? error), runId, runtimeLoad: !this.booted && error?.reload !== false,
        wasmBytes: this.memory()});
      return;
    }
    if (this.controller.signal.aborted) return;
    if (type === 'prepare') { this.post({prepared: true, wasmBytes: this.memory()}); return; }
    this.post({stage: this.text.running, phase: 'running', wasmBytes: this.memory()});
    let result;
    try {
      this.controller.signal.throwIfAborted();
      result = await this.machine.exec(data, this.context);
    } catch (error) {
      this.post({error: String(error?.message ?? error), runId, runtimeLoad: false, wasmBytes: this.memory()});
      return;
    }
    this.post({...result, runId, wasmBytes: this.memory()});
  }
  destroy() {
    if (this.destroyed || !this.machine) return;
    this.destroyed = true;
    try { Promise.resolve(this.machine.destroy?.()).catch(() => {}); } catch { /* Already gone. */ }
  }
  terminate() {
    this.controller.abort();
    this.installed = null;
    this.destroy();
  }
}
