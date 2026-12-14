interface Bucket {
  failures: number;
  blockedUntil: number;
  lastFailureAt: number;
}

const SOURCE_WINDOW_MS = 15 * 60 * 1000;
const GLOBAL_WINDOW_MS = 10 * 60 * 1000;

export class LoginRateLimiter {
  private readonly sources = new Map<string, Bucket>();
  private globalBucket: Bucket = { failures: 0, blockedUntil: 0, lastFailureAt: 0 };

  check(sourceKey: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    if (this.globalBucket.blockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((this.globalBucket.blockedUntil - now) / 1000),
      };
    }
    const bucket = this.sources.get(sourceKey);
    if (bucket && bucket.blockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  recordFailure(sourceKey: string, now = Date.now()): void {
    const existing = this.sources.get(sourceKey);
    const failures =
      existing && now - existing.lastFailureAt <= SOURCE_WINDOW_MS ? existing.failures + 1 : 1;
    const delayMs = failures >= 5 ? Math.min(60_000, 2 ** (failures - 5) * 2_000) : 0;
    this.sources.set(sourceKey, {
      failures,
      lastFailureAt: now,
      blockedUntil: delayMs > 0 ? now + delayMs : 0,
    });

    const globalFailures =
      now - this.globalBucket.lastFailureAt <= GLOBAL_WINDOW_MS
        ? this.globalBucket.failures + 1
        : 1;
    const globalDelayMs =
      globalFailures >= 20 ? Math.min(120_000, 2 ** Math.min(6, globalFailures - 20) * 5_000) : 0;
    this.globalBucket = {
      failures: globalFailures,
      lastFailureAt: now,
      blockedUntil: globalDelayMs > 0 ? now + globalDelayMs : 0,
    };
  }

  recordSuccess(sourceKey: string): void {
    this.sources.delete(sourceKey);
  }

  reset(): void {
    this.sources.clear();
    this.globalBucket = { failures: 0, blockedUntil: 0, lastFailureAt: 0 };
  }
}

const globalForLimiter = globalThis as typeof globalThis & {
  __evantheLoginLimiter?: LoginRateLimiter;
};

export function getLoginRateLimiter(): LoginRateLimiter {
  if (!globalForLimiter.__evantheLoginLimiter) {
    globalForLimiter.__evantheLoginLimiter = new LoginRateLimiter();
  }
  return globalForLimiter.__evantheLoginLimiter;
}
