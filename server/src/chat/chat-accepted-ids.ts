/*
 * chat-accepted-ids.ts — the client ids of the sends a session accepted (the last `max`): a send with a known id is a duplicate (D-1).
 */
export class AcceptedIds {
  private readonly ids = new Set<string>();

  constructor(private readonly max = 200) {}

  has(id: string): boolean {
    return this.ids.has(id);
  }

  delete(id: string): void {
    this.ids.delete(id);
  }

  add(id: string): void {
    this.ids.add(id);
    if (this.ids.size > this.max) this.ids.delete(this.ids.values().next().value as string); // oldest first
  }
}
