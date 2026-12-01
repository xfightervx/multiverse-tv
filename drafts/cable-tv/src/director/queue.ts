export type RequestSource = 'redemption' | 'bits' | 'chat';

export interface TuneRequest {
  channel: number;
  user: string;
  source: RequestSource;
  /** ms timestamp */
  at: number;
}

/** up to 10 digits, so viewers can type phone-number-like channels */
export const MAX_CHANNEL = 9_999_999_999;

const PRIORITY: Record<RequestSource, number> = { redemption: 3, bits: 2, chat: 1 };

/**
 * Decides which channel airs next. Paid requests (channel-point redemptions, then bits) go first in
 * arrival order; plain chat numbers are votes, and the most-voted channel wins.
 */
export class TuneQueue {
  private requests: TuneRequest[] = [];

  push(req: TuneRequest): void {
    if (!Number.isSafeInteger(req.channel) || req.channel < 0 || req.channel > MAX_CHANNEL) return;
    this.requests.push(req);
  }

  /** Parses a chat message; only a bare number counts, so chat can never inject prompt text. */
  pushChat(user: string, message: string, at = Date.now()): void {
    const m = message.trim().match(/^#?(\d{1,10})$/);
    if (m) this.push({ channel: Number(m[1]), user, source: 'chat', at });
  }

  next(): TuneRequest | undefined {
    const paid = this.requests.filter((r) => r.source !== 'chat');
    let chosen: TuneRequest | undefined;
    if (paid.length) {
      chosen = paid.sort((a, b) => PRIORITY[b.source] - PRIORITY[a.source] || a.at - b.at)[0];
      this.requests.splice(this.requests.indexOf(chosen), 1);
      return chosen;
    }
    const votes = new Map<number, TuneRequest[]>();
    for (const r of this.requests) votes.set(r.channel, [...(votes.get(r.channel) ?? []), r]);
    const ranked = [...votes.values()].sort((a, b) => b.length - a.length || a[0].at - b[0].at);
    chosen = ranked[0]?.[0];
    // a vote round is consumed once a winner airs
    this.requests = [];
    return chosen;
  }

  get size(): number {
    return this.requests.length;
  }
}
