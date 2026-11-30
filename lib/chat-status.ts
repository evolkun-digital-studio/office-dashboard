import type { Conversation, MemberInfo, Message, PersonLite } from "@/types";

export type MessageStatus = "pending" | "sent" | "delivered" | "read" | "failed";
export type ReceiptPerson = PersonLite & Pick<MemberInfo, "status" | "createdAt">;
const millis = (t: { toMillis(): number } | null | undefined) => t?.toMillis() ?? 0;

/** Current audience; Team history excludes accounts created after the message. */
export function messageAudience(c: Conversation, m: Pick<Message, "senderId" | "createdAt">, staff: readonly ReceiptPerson[] = []): ReceiptPerson[] {
  const people = new Map<string, ReceiptPerson>();
  Object.entries(c.memberInfo ?? {}).forEach(([id, p]) => people.set(id, { id, ...p }));
  staff.forEach((p) => people.set(p.id, p));
  const ids = c.type === "direct" ? c.members : c.id === "team" ? staff.map((p) => p.id)
    : c.id.startsWith("group_") ? c.members : [...c.members, ...[...people.values()].filter((p) => p.role === "admin").map((p) => p.id)];
  return [...new Set(ids)].filter((id) => id !== m.senderId).flatMap((id) => {
    const p = people.get(id);
    if (c.id.startsWith("group_") && millis(c.joinedAt?.[id]) > millis(m.createdAt)) return [];
    if (p?.status && p.status !== "active") return [];
    if (c.id === "team" && (!p || p.role === "client" || millis(p.createdAt) > millis(m.createdAt))) return [];
    return [p ?? { id, name: "Someone", role: "employee" as const }];
  });
}

export interface ReceiptEntry { person: ReceiptPerson; at: number; deliveredAt?: number }
export interface MessageReceipt {
  status: MessageStatus;
  read: ReceiptEntry[];
  delivered: ReceiptEntry[];
  waiting: ReceiptPerson[];
  everyone: boolean;
}

/** Pure selector. A read timestamp also proves delivery; empty audiences never turn blue. */
export function messageReceipt(c: Conversation, m: Pick<Message, "senderId" | "createdAt"> & { pending?: boolean; local?: string }, staff: readonly ReceiptPerson[] = [], receipts = true): MessageReceipt {
  const read: ReceiptEntry[] = [], delivered: ReceiptEntry[] = [], waiting: ReceiptPerson[] = [];
  const audience = messageAudience(c, m, staff);
  const at = millis(m.createdAt);
  for (const person of audience) {
    const r = millis(c.lastRead?.[person.id]);
    const d = Math.max(millis(c.lastDelivered?.[person.id]), r);
    if (at > 0 && receipts && r >= at) read.push({ person, at: r, deliveredAt: millis(c.lastDelivered?.[person.id]) >= at ? millis(c.lastDelivered?.[person.id]) : r });
    else if (at > 0 && d >= at) delivered.push({ person, at: d });
    else waiting.push(person);
  }
  read.sort((a, b) => a.at - b.at);
  delivered.sort((a, b) => a.at - b.at);
  const everyone = audience.length > 0 && read.length === audience.length;
  const status = m.local === "failed" ? "failed" : m.pending || m.local ? "pending" : everyone ? "read"
    : audience.length > 0 && waiting.length === 0 ? "delivered" : "sent";
  return { status, read, delivered, waiting, everyone };
}
