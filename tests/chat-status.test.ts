import { test } from "node:test";
import assert from "node:assert/strict";
import { Timestamp } from "firebase/firestore";
import { messageAudience, messageReceipt, type ReceiptPerson } from "../lib/chat-status";
import type { Conversation } from "../types";

const ts = Timestamp.fromMillis;
const message = { senderId: "alice", createdAt: ts(100) };
const dm: Conversation = { id: "dm_alice_bob", type: "direct", members: ["alice", "bob"] };
const staff: ReceiptPerson[] = ["alice", "bob", "boss"].map((id) => ({ id, name: id, role: id === "boss" ? "admin" : "employee", status: "active", createdAt: ts(10) }));
const team: Conversation = { id: "team", type: "group", members: [] };

test("DM: sent, delivered, seen; read also proves delivery", () => {
  assert.equal(messageReceipt(dm, message).status, "sent");
  const delivered = messageReceipt({ ...dm, lastDelivered: { bob: ts(100) } }, message);
  assert.equal(delivered.status, "delivered");
  assert.equal(delivered.delivered[0].at, 100);
  const seen = messageReceipt({ ...dm, lastRead: { bob: ts(110) } }, message);
  assert.equal(seen.status, "read");
  assert.equal(seen.read[0].at, 110);
});
test("group: partial delivery, everyone delivered, partial read, everyone read", () => {
  assert.equal(messageReceipt({ ...team, lastDelivered: { bob: ts(101) } }, message, staff).status, "sent");
  const partial = messageReceipt({ ...team, lastRead: { bob: ts(110) }, lastDelivered: { boss: ts(105) } }, message, staff);
  assert.equal(partial.status, "delivered");
  assert.equal(partial.read.length, 1);
  assert.equal(partial.delivered.length, 1);
  assert.equal(partial.everyone, false);
  const all = messageReceipt({ ...team, lastRead: { bob: ts(110), boss: ts(120) } }, message, staff);
  assert.equal(all.status, "read");
  assert.equal(all.everyone, true);
});
test("Team excludes late joiners, banned and removed people, and clients", () => {
  const people: ReceiptPerson[] = [...staff,
    { id: "late", name: "Late", role: "employee", status: "active", createdAt: ts(101) },
    { id: "removed", name: "Removed", role: "employee", status: "removed" },
    { id: "banned", name: "Banned", role: "admin", status: "banned" },
    { id: "client", name: "Client", role: "client", status: "active" }];
  assert.deepEqual(messageAudience(team, message, people).map((p) => p.id), ["bob", "boss"]);
});
test("client audience includes active admins outside members, excludes former members", () => {
  const c: Conversation = { id: "client_acme", type: "client", members: ["alice", "acme"], memberInfo: {
    acme: { name: "Acme", role: "client", status: "active" },
    former: { name: "Former", role: "employee", status: "active" },
    banned: { name: "Banned", role: "admin", status: "banned" },
  } };
  assert.deepEqual(messageAudience(c, message, staff).map((p) => p.id), ["acme", "boss"]);
});
test("client viewer uses only room memberInfo", () => {
  const c: Conversation = { id: "client_acme", type: "client", members: ["acme", "bob"], memberInfo: {
    bob: { name: "Bob", role: "employee", status: "banned" }, boss: { name: "Boss", role: "admin", status: "active" },
  } };
  assert.deepEqual(messageAudience(c, { ...message, senderId: "acme" }).map((p) => p.id), ["boss"]);
});
test("receipts hidden: no reader identities, delivery still works", () => {
  const r = messageReceipt({ ...dm, lastRead: { bob: ts(110) } }, message, [], false);
  assert.equal(r.status, "delivered");
  assert.deepEqual(r.read, []);
});
test("pending, failed, old timestamps, empty audience and unresolved timestamp", () => {
  assert.equal(messageReceipt(dm, { ...message, pending: true }).status, "pending");
  assert.equal(messageReceipt(dm, { ...message, pending: true, local: "failed" }).status, "failed");
  assert.equal(messageReceipt({ ...dm, lastRead: { bob: ts(99) } }, message).status, "sent");
  assert.equal(messageReceipt(team, message, []).status, "sent");
  assert.equal(messageReceipt(dm, { ...message, createdAt: null }).status, "sent");
});

test("DM info keeps the delivery watermark distinct from the later read watermark", () => {
  const receipt = messageReceipt({ ...dm, lastDelivered: { bob: ts(105) }, lastRead: { bob: ts(120) } }, message);
  assert.equal(receipt.read[0].at, 120);
  assert.equal(receipt.read[0].deliveredAt, 105);
});

test("custom group audience excludes non-member admins and people added after the message", () => {
  const c: Conversation = { id: "group_design", type: "group", members: ["alice", "bob", "late"], joinedAt: { bob: ts(50), late: ts(101) } };
  assert.deepEqual(messageAudience(c, message, [...staff, { id: "late", name: "Late", role: "employee", status: "active" }]).map((p) => p.id), ["bob"]);
});
