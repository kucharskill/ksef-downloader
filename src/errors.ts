export class KsefError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
  }
}

export class RateLimitError extends KsefError {
  constructor(
    public readonly group: string,
    public readonly retryAfterMs: number,
  ) {
    super(`KSeF limit for ${group}. Resume in ${Math.ceil(retryAfterMs / 1000)} seconds.`, 429);
  }
}
