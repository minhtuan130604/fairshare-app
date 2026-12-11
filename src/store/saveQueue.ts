export const PERSISTENCE_TIMEOUT_MS = 30_000;
export const UNKNOWN_WRITE = 'Cloud response timed out; commit status is unknown. Local changes are retained.';
type Result = { status: 'saved' | 'error' | 'cancelled' | 'superseded'; error?: string };
type Job = {
  revision: string;
  valid: () => boolean;
  write: () => PromiseLike<{ error: { message: string } | null }>;
  notify: (result: Result | { status: 'queued' | 'saving' }) => void;
  promise: Promise<Result>;
  finish: (result: Result) => void;
  timer?: ReturnType<typeof setTimeout>;
  deadline?: ReturnType<typeof setTimeout>;
  ready: boolean;
};
type Lane = { queued?: Job; flight?: Job };

/** A timed-out transport keeps its physical lock until it settles. Never race a retry against it. */
export class SaveQueue {
  private lanes = new Map<string, Lane>();

  enqueue(key: string, input: Pick<Job, 'revision' | 'valid' | 'write' | 'notify'>): Promise<Result> {
    let lane = this.lanes.get(key);
    if (!lane) { lane = {}; this.lanes.set(key, lane); }
    if (lane.queued?.revision === input.revision && lane.queued.valid()) return lane.queued.promise;
    if (!lane.queued && lane.flight?.revision === input.revision && lane.flight.valid()) return lane.flight.promise;
    lane.queued?.finish({ status: 'superseded' });
    let resolve!: (result: Result) => void;
    let finished = false;
    const job: Job = {
      ...input, ready: false,
      promise: new Promise<Result>(done => { resolve = done; }),
      finish: result => {
        if (finished) return;
        finished = true;
        clearTimeout(job.timer); clearTimeout(job.deadline);
        job.notify(result); resolve(result);
      },
    };
    lane.queued = job;
    job.notify({ status: 'queued' });
    job.timer = setTimeout(() => { job.ready = true; this.pump(key, lane); }, 800);
    job.deadline = setTimeout(() => {
      if (lane.queued === job) lane.queued = undefined;
      job.finish({ status: 'error', error: UNKNOWN_WRITE });
    }, PERSISTENCE_TIMEOUT_MS);
    this.pump(key, lane);
    return job.promise;
  }

  busy(key: string) { const lane = this.lanes.get(key); return Boolean(lane?.flight || lane?.queued); }

  flush() {
    for (const [key, lane] of this.lanes) {
      if (lane.queued) { clearTimeout(lane.queued.timer); lane.queued.ready = true; }
      this.pump(key, lane);
    }
  }

  cancel() {
    for (const [key, lane] of this.lanes) {
      lane.queued?.finish({ status: 'cancelled' }); lane.queued = undefined;
      lane.flight?.finish({ status: 'cancelled' });
      // Old session transports still own their lock, even after client cancellation.
      if (!lane.flight) this.lanes.delete(key);
    }
  }

  private pump(key: string, lane: Lane) {
    if (lane.flight || !lane.queued?.ready) return;
    const job = lane.queued; lane.queued = undefined;
    if (!job.valid()) { job.finish({ status: 'cancelled' }); this.pump(key, lane); return; }
    lane.flight = job;
    job.notify({ status: 'saving' });
    void (async () => {
      try {
        const { error } = await job.write();
        job.finish(!job.valid() ? { status: 'cancelled' } : error
          ? { status: 'error', error: error.message } : { status: 'saved' });
      } catch (error) {
        job.finish(!job.valid() ? { status: 'cancelled' } : { status: 'error', error: error instanceof Error ? error.message : 'Cloud write failed' });
      } finally {
        lane.flight = undefined;
        this.pump(key, lane);
        if (!lane.flight && !lane.queued) this.lanes.delete(key);
      }
    })();
  }
}

/** Bounds UI reads/waits; timeout says nothing about server commit/rollback. */
export async function bounded<T>(
  request: PromiseLike<T>,
  timeoutMs = PERSISTENCE_TIMEOUT_MS,
  timeoutError = new Error(UNKNOWN_WRITE),
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve(request), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(timeoutError), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
