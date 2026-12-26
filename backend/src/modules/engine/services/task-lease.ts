import type { EngineOptions } from '../engine.constants';

/**
 * A worker's side of a task lease. Renews it regularly, and aborts `signal`
 * when the task is no longer ours: another worker has it, or no renewal
 * succeeded before the lease ran out.
 */
export class TaskLease {
  private readonly controller = new AbortController();
  readonly signal = this.controller.signal;
  private readonly heartbeat: NodeJS.Timeout;
  private deadline: NodeJS.Timeout;
  private isRenewing = false;
  private isStopped = false;

  constructor(
    claimedAt: number,
    private readonly options: Pick<EngineOptions, 'leaseMs' | 'heartbeatMs'>,
    private readonly renew: () => Promise<boolean>,
  ) {
    this.extendFrom(claimedAt);
    this.heartbeat = setInterval(() => void this.tick(), options.heartbeatMs);
  }

  stopRenewing() {
    this.isStopped = true;
    clearInterval(this.heartbeat);
  }

  dispose() {
    this.stopRenewing();
    clearTimeout(this.deadline);
  }

  private async tick() {
    if (this.isRenewing) return;
    this.isRenewing = true;
    const sentAt = performance.now();
    try {
      const isOwner = await this.renew();
      if (this.isStopped) return;
      if (isOwner) this.extendFrom(sentAt);
      else this.controller.abort();
    } catch {
      // The database may be back before the lease ends, so keep trying.
    } finally {
      this.isRenewing = false;
    }
  }

  private extendFrom(start: number) {
    clearTimeout(this.deadline);
    const remaining = start + this.options.leaseMs - performance.now();
    this.deadline = setTimeout(() => this.controller.abort(), Math.max(0, remaining));
  }
}
