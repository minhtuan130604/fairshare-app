// Coalesce identical concurrent reads, without caching completed sensitive data.
export class ReadFlight<T> {
  private readonly pending = new Map<string, Promise<T>>();

  run(key: string, load: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key);
    if (existing) return existing;
    let flight: Promise<T>;
    try { flight = load(); }
    catch (error) { flight = Promise.reject(error); }
    this.pending.set(key, flight);
    const cleanup = () => {
      if (this.pending.get(key) === flight) this.pending.delete(key);
    };
    void flight.then(cleanup, cleanup);
    return flight;
  }

  invalidate(key: string) { this.pending.delete(key); }
}
