/**
 * Security-rules tests. Run against the local emulator:
 *   npm run test:rules
 * (needs the Firebase CLI and Java; see README)
 */
import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Timestamp,

} from "firebase/firestore";

let env: RulesTestEnvironment;
const today = new Date().toISOString().slice(0, 10); // UTC date is always within the editable window

const admin = () => env.authenticatedContext("boss", { role: "admin" }).firestore();
const alice = () => env.authenticatedContext("alice", { role: "employee" }).firestore();
const bob = () => env.authenticatedContext("bob", { role: "employee" }).firestore();
const acme = () => env.authenticatedContext("acme", { role: "client" }).firestore();
const DM = "dm_alice_bob";
type Db = ReturnType<typeof alice>;

// `firebase emulators:exec` sets FIRESTORE_EMULATOR_HOST; default to the standard port.
const [emuHost, emuPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-office",
    firestore: { rules: readFileSync(process.env.RULES_FILE ?? "firestore.rules", "utf8"), host: emuHost, port: Number(emuPort) },
  });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const user = (role: string, status = "active") => ({
      name: "x", loginId: "x", role, jobRole: "Dev", status, online: false, lastSeen: null, sessionVersion: 0,
    });
    await setDoc(doc(db, "users/boss"), user("admin"));
    await setDoc(doc(db, "users/alice"), user("employee"));
    await setDoc(doc(db, "users/bob"), user("employee"));
    await setDoc(doc(db, "users/acme"), { ...user("client"), name: "Acme Ltd" });
    await setDoc(doc(db, "clients/acme"), {
      name: "Acme Ltd", projectName: "Site", brief: "b", assignees: ["alice"], chatMembers: ["alice"], status: "active",
    });
    await setDoc(doc(db, "conversations/team"), { type: "group", title: "Team", members: [] });
    await setDoc(doc(db, "conversations/client_acme"), {
      type: "client",
      clientId: "acme",
      members: ["acme", "alice"],
      memberInfo: { acme: { name: "Acme Ltd", role: "client" }, alice: { name: "x", role: "employee" }, boss: { name: "x", role: "admin" } },
    });
    await setDoc(doc(db, "tasks/t1"), { title: "T", assignedTo: "alice", status: "pending", priority: "low" });
    await setDoc(doc(db, "calls/c1"), { employeeId: "alice", status: "waiting", acknowledgedAt: null });
    await setDoc(doc(db, "dailyUpdates/alice_2020-01-01"), { employeeId: "alice", date: "2020-01-01", content: "old" });
  });
});

describe("users", () => {
  // Staff can see each other (chat directory, presence, profiles); never clients.
  test("employee reads own doc and other staff, not clients", async () => {
    await assertSucceeds(getDoc(doc(alice(), "users/alice")));
    await assertSucceeds(getDoc(doc(alice(), "users/bob")));
    await assertFails(getDoc(doc(alice(), "users/acme")));
    await assertFails(getDoc(doc(acme(), "users/bob")));
  });
  test("employee heartbeat only", async () => {
    await assertSucceeds(updateDoc(doc(alice(), "users/alice"), { online: true, lastSeen: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { role: "admin" }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { name: "Hacker" }));
  });
  test("admin cannot change own role but can edit others", async () => {
    await assertFails(updateDoc(doc(admin(), "users/boss"), { role: "employee" }));
    await assertSucceeds(updateDoc(doc(admin(), "users/alice"), { jobRole: "SEO Specialist" }));
  });
  test("banned employee loses access", async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "users/alice"), { status: "banned" }));
    await assertFails(getDoc(doc(alice(), "tasks/t1")));
    await assertSucceeds(getDoc(doc(alice(), "users/alice"))); // can still see why
  });
});

describe("tasks", () => {
  test("employee reads own task only", async () => {
    await assertSucceeds(getDoc(doc(alice(), "tasks/t1")));
    await assertFails(getDoc(doc(bob(), "tasks/t1")));
  });
  test("employee changes status only", async () => {
    await assertSucceeds(
      updateDoc(doc(alice(), "tasks/t1"), { status: "done", updatedAt: serverTimestamp(), completedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(doc(alice(), "tasks/t1"), { title: "Changed" }));
    await assertFails(updateDoc(doc(alice(), "tasks/t1"), { status: "archived", updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(alice(), "tasks/t2"), { title: "Mine", assignedTo: "alice" }));
  });
});

describe("calls", () => {
  test("employee acknowledges own waiting call", async () => {
    await assertFails(updateDoc(doc(bob(), "calls/c1"), { status: "acknowledged", acknowledgedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "calls/c1"), { status: "cancelled", acknowledgedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice(), "calls/c1"), { status: "acknowledged", acknowledgedAt: serverTimestamp() }));
  });
  test("employee cannot create calls", async () => {
    await assertFails(setDoc(doc(alice(), "calls/c2"), { employeeId: "alice", status: "waiting", calledAt: Timestamp.now() }));
  });
});

describe("dailyUpdates", () => {
  const today_ = () => ({
    employeeId: "alice", date: today, content: "Did things", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  test("employee creates and edits today's update", async () => {
    await assertSucceeds(setDoc(doc(alice(), `dailyUpdates/alice_${today}`), today_()));
    await assertSucceeds(updateDoc(doc(alice(), `dailyUpdates/alice_${today}`), { content: "More", updatedAt: serverTimestamp() }));
  });
  test("wrong id, other person or old day is rejected", async () => {
    await assertFails(setDoc(doc(alice(), `dailyUpdates/random`), today_()));
    await assertFails(setDoc(doc(bob(), `dailyUpdates/alice_${today}`), today_()));
    await assertFails(updateDoc(doc(alice(), "dailyUpdates/alice_2020-01-01"), { content: "edit", updatedAt: serverTimestamp() }));
  });
});

describe("jobRoles", () => {
  // Staff read roles (the content calendar derives teams from them); only admins write.
  test("admins write; staff read; clients nothing", async () => {
    await assertSucceeds(setDoc(doc(admin(), "jobRoles/r1"), { name: "QA", team: "development" }));
    await assertSucceeds(getDoc(doc(alice(), "jobRoles/r1")));
    await assertFails(setDoc(doc(alice(), "jobRoles/r2"), { name: "Hacker", team: "creative" }));
    await assertFails(updateDoc(doc(alice(), "jobRoles/r1"), { team: "creative" }));
    await assertFails(getDoc(doc(acme(), "jobRoles/r1")));
  });
});

const msg = (senderId: string, senderName: string, senderRole: string) => ({
  senderId, senderName, senderRole, text: "hi", createdAt: serverTimestamp(),
});

describe("chat", () => {
  test("team room: staff yes, clients no", async () => {
    await assertSucceeds(addDoc(collection(bob(), "conversations/team/messages"), msg("bob", "x", "employee")));
    await assertSucceeds(getDocs(collection(alice(), "conversations/team/messages")));
    await assertFails(getDocs(collection(acme(), "conversations/team/messages")));
  });
  test("can't fake sender, name or role", async () => {
    await assertFails(addDoc(collection(bob(), "conversations/team/messages"), msg("alice", "x", "employee")));
    await assertFails(addDoc(collection(bob(), "conversations/team/messages"), msg("bob", "Boss", "employee")));
    await assertFails(addDoc(collection(bob(), "conversations/team/messages"), msg("bob", "x", "admin")));
  });
  test("DMs are private to the two people, even from admins", async () => {
    await assertSucceeds(
      setDoc(doc(alice(), `conversations/${DM}`), {
        type: "direct", members: ["alice", "bob"], memberInfo: {}, createdAt: serverTimestamp(),
        lastMessage: "hi", lastMessageAt: serverTimestamp(), lastSenderId: "alice", lastRead: {},
      }),
    );
    await assertSucceeds(addDoc(collection(bob(), `conversations/${DM}/messages`), msg("bob", "x", "employee")));
    await assertFails(getDocs(collection(admin(), `conversations/${DM}/messages`)));
    await assertFails(getDoc(doc(acme(), `conversations/${DM}`)));
  });
  test("a client can't open a DM with staff", async () => {
    await assertFails(addDoc(collection(acme(), "conversations/dm_acme_bob/messages"), msg("acme", "Acme Ltd", "client")));
  });
  test("client room: client + chat members + admin only", async () => {
    await assertSucceeds(addDoc(collection(acme(), "conversations/client_acme/messages"), msg("acme", "Acme Ltd", "client")));
    await assertSucceeds(addDoc(collection(alice(), "conversations/client_acme/messages"), msg("alice", "x", "employee")));
    await assertSucceeds(getDocs(collection(admin(), "conversations/client_acme/messages")));
    await assertFails(getDocs(collection(bob(), "conversations/client_acme/messages")));
  });
  test("only your own read marker", async () => {
    await assertSucceeds(updateDoc(doc(alice(), "conversations/team"), { "lastRead.alice": serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "conversations/team"), { "lastRead.bob": serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "conversations/client_acme"), { members: ["acme", "alice", "bob"] }));
  });
  test("inbox query only returns your rooms", async () => {
    await assertSucceeds(getDocs(query(collection(alice(), "conversations"), where("members", "array-contains", "alice"))));
    await assertFails(getDocs(query(collection(alice(), "conversations"), where("type", "==", "client"))));
  });
});

describe("clients", () => {
  test("client sees own project only; staff can't list users who are clients", async () => {
    await assertSucceeds(getDoc(doc(acme(), "clients/acme")));
    await assertFails(getDoc(doc(acme(), "users/alice")));
    await assertFails(getDoc(doc(bob(), "clients/acme")));
    await assertSucceeds(getDoc(doc(alice(), "clients/acme")));
    await assertFails(getDoc(doc(alice(), "users/acme")));
    await assertSucceeds(getDocs(query(collection(alice(), "users"), where("role", "in", ["admin", "employee"]))));
  });
  test("only admins edit clients", async () => {
    await assertFails(updateDoc(doc(alice(), "clients/acme"), { chatMembers: ["alice", "bob"] }));
    await assertSucceeds(updateDoc(doc(admin(), "clients/acme"), { chatMembers: ["alice", "bob"] }));
  });
});

/* ---------------- profile fields ---------------- */

describe("profile fields", () => {
  const photo = (kb: number) => "data:image/webp;base64," + "A".repeat(kb * 1024);

  test("employee edits own profile fields", async () => {
    await assertSucceeds(
      updateDoc(doc(alice(), "users/alice"), {
        bio: "Hi, I build things.",
        headline: "Shipping checkout",
        pronouns: "she/her",
        location: "Pune",
        phone: "+91 98 7654 3210",
        skills: ["React", "Firebase"],
        links: ["https://example.com"],
        avatarTint: 3,
        photo: photo(30),
        photoThumb: photo(4),
      }),
    );
    await assertSucceeds(updateDoc(doc(alice(), "users/alice"), { photo: null, photoThumb: null }));
  });

  test("nobody changes their own role, status, name, jobRole or sessionVersion", async () => {
    // Every patch really changes the value (a no-op write is not a change).
    const patches = (role: string) => [{ role }, { status: "banned" }, { name: "New Name" }, { jobRole: "CEO" }, { sessionVersion: 7 }];
    for (const patch of patches("admin")) {
      await assertFails(updateDoc(doc(alice(), "users/alice"), { bio: "ok", ...patch }));
    }
    for (const patch of patches("employee")) {
      await assertFails(updateDoc(doc(admin(), "users/boss"), patch));
    }
    for (const patch of patches("employee")) {
      await assertFails(updateDoc(doc(acme(), "users/acme"), patch));
    }
    await assertSucceeds(updateDoc(doc(admin(), "users/boss"), { bio: "Office admin" }));
    await assertSucceeds(updateDoc(doc(admin(), "users/alice"), { name: "Alice A." })); // admins edit others
  });

  test("profile size and type checks", async () => {
    await assertFails(updateDoc(doc(alice(), "users/alice"), { bio: "x".repeat(301) }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { headline: "x".repeat(81) }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { skills: Array.from({ length: 11 }, (_, i) => `s${i}`) }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { skills: ["x".repeat(25)] }));
    await assertFails(
      updateDoc(doc(alice(), "users/alice"), { links: ["https://a.co", "https://b.co", "https://c.co", "https://d.co"] }),
    );
    await assertFails(updateDoc(doc(alice(), "users/alice"), { links: ["http://insecure.example.com"] }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { photo: photo(61) }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { photo: "javascript:alert(1)" }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { avatarTint: 6 }));
  });

  test("other people's profiles are off limits", async () => {
    await assertFails(updateDoc(doc(bob(), "users/alice"), { bio: "hacked" }));
    await assertFails(updateDoc(doc(acme(), "users/alice"), { bio: "hacked" }));
  });

  test("clients edit only photo, bio, headline and links", async () => {
    await assertSucceeds(
      updateDoc(doc(acme(), "users/acme"), {
        bio: "We make widgets.",
        headline: "Founder",
        links: ["https://acme.example"],
        avatarTint: 1,
      }),
    );
    await assertFails(updateDoc(doc(acme(), "users/acme"), { phone: "123" }));
    await assertFails(updateDoc(doc(acme(), "users/acme"), { skills: ["sales"] }));
    await assertFails(updateDoc(doc(acme(), "users/acme"), { online: true, lastSeen: serverTimestamp() }));
    await assertFails(updateDoc(doc(acme(), "users/acme"), { name: "Acme Inc" }));
  });
});

/* ---------------- activity ---------------- */

describe("activity", () => {
  const id = (uid: string, date = today) => `activity/${uid}_${date}`;
  const beat = (uid: string, date = today) => ({
    uid,
    date,
    activeMinutes: increment(1),
    lastSeenAt: serverTimestamp(),
    firstSeenAt: serverTimestamp(),
  });

  test("first heartbeat of the day creates your own doc; reads are yours (or an admin's)", async () => {
    await assertSucceeds(setDoc(doc(alice(), id("alice")), beat("alice"), { merge: true }));
    await assertSucceeds(getDoc(doc(alice(), id("alice"))));
    await assertSucceeds(getDoc(doc(alice(), id("alice", "2020-01-05")))); // own, even if missing
    await assertSucceeds(getDocs(query(collection(alice(), "activity"), where("uid", "==", "alice"))));
    await assertSucceeds(getDocs(query(collection(admin(), "activity"), where("uid", "==", "alice"))));
    await assertFails(getDoc(doc(bob(), id("alice"))));
    await assertFails(getDocs(query(collection(bob(), "activity"), where("uid", "==", "alice"))));
    await assertFails(getDoc(doc(acme(), id("alice"))));
  });

  test("only your own doc, only an editable day, staff only", async () => {
    await assertFails(setDoc(doc(bob(), id("alice")), beat("alice"), { merge: true }));
    await assertFails(setDoc(doc(bob(), id("bob")), beat("alice"), { merge: true }));
    await assertFails(setDoc(doc(alice(), id("alice", "2020-01-02")), beat("alice", "2020-01-02"), { merge: true }));
    await assertFails(setDoc(doc(acme(), id("acme")), beat("acme"), { merge: true }));
  });

  test("only +1 steps and no other fields", async () => {
    await assertFails(setDoc(doc(alice(), id("alice")), { ...beat("alice"), activeMinutes: 5 }));
    await assertFails(setDoc(doc(alice(), id("alice")), { ...beat("alice"), extra: true }, { merge: true }));

    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), id("alice")), {
        uid: "alice",
        date: today,
        activeMinutes: 10,
        messagesSent: 2,
        firstSeenAt: Timestamp.fromMillis(Date.now() - 3_600_000),
        lastSeenAt: Timestamp.fromMillis(Date.now() - 120_000),
      }),
    );
    const ref = (db: Db) => doc(db, id("alice"));
    await assertFails(updateDoc(ref(alice()), { activeMinutes: increment(2), lastSeenAt: serverTimestamp() }));
    await assertFails(
      updateDoc(ref(alice()), { activeMinutes: increment(1), lastSeenAt: serverTimestamp(), firstSeenAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(ref(alice()), { activeMinutes: increment(1), lastSeenAt: Timestamp.fromMillis(Date.now()) }));
    await assertFails(updateDoc(ref(alice()), { messagesSent: increment(1), activeMinutes: increment(1) }));
    await assertFails(updateDoc(ref(alice()), { uid: "bob" }));
    await assertSucceeds(updateDoc(ref(alice()), { activeMinutes: increment(1), lastSeenAt: serverTimestamp() }));
    // A second minute straight away (e.g. another tab) is refused.
    await assertFails(updateDoc(ref(alice()), { activeMinutes: increment(1), lastSeenAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref(alice()), { messagesSent: increment(1) }));
    await assertFails(updateDoc(ref(alice()), { messagesSent: increment(3) }));
    await assertFails(updateDoc(ref(bob()), { messagesSent: increment(1) }));
  });
});

/* ---------------- tasks.completedAt ---------------- */

describe("tasks.completedAt", () => {
  test("set when done, cleared when moved back", async () => {
    const t = (db: Db) => doc(db, "tasks/t1");
    await assertFails(updateDoc(t(alice()), { status: "done", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(t(alice()), { status: "done", updatedAt: serverTimestamp(), completedAt: Timestamp.now() }));
    await assertFails(
      updateDoc(t(alice()), { status: "in_progress", updatedAt: serverTimestamp(), completedAt: serverTimestamp() }),
    );
    await assertSucceeds(updateDoc(t(alice()), { status: "done", updatedAt: serverTimestamp(), completedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(t(alice()), { status: "pending", updatedAt: serverTimestamp(), completedAt: null }));
    await assertFails(updateDoc(t(bob()), { status: "done", updatedAt: serverTimestamp(), completedAt: serverTimestamp() }));
  });
});

/* ---------------- mentions, mentionedAt, typing, replyTo ---------------- */

describe("mentions", () => {
  const withMentions = (senderId: string, role: string, mentions: string[]) => ({
    ...msg(senderId, senderId === "acme" ? "Acme Ltd" : "x", role),
    mentions,
  });

  test("mentions list on a message", async () => {
    const team = (db: Db) => collection(db, "conversations/team/messages");
    await assertSucceeds(addDoc(team(bob()), withMentions("bob", "employee", ["alice"])));
    await assertFails(addDoc(team(bob()), withMentions("bob", "employee", Array.from({ length: 21 }, (_, i) => `u${i}`))));
    await assertFails(addDoc(team(bob()), withMentions("bob", "employee", ["everyone"])));
    await assertSucceeds(addDoc(team(admin()), withMentions("boss", "admin", ["everyone"])));
    await assertFails(addDoc(team(bob()), { ...withMentions("bob", "employee", ["alice"]), pinned: true }));
  });

  test("mentionedAt: with a message, for people in the room, at request.time", async () => {
    const send = (db: Db, cid: string, senderId: string, role: string, who: Record<string, unknown>) => {
      const b = writeBatch(db);
      b.update(doc(db, `conversations/${cid}`), {
        lastMessage: "hi",
        lastMessageAt: serverTimestamp(),
        lastSenderId: senderId,
        ...Object.fromEntries(Object.entries(who).map(([k, v]) => [`mentionedAt.${k}`, v])),
      });
      b.set(doc(collection(db, `conversations/${cid}/messages`)), withMentions(senderId, role, Object.keys(who)));
      return b.commit();
    };
    await assertSucceeds(send(bob(), "team", "bob", "employee", { alice: serverTimestamp() }));
    await assertSucceeds(send(acme(), "client_acme", "acme", "client", { alice: serverTimestamp(), boss: serverTimestamp() }));

    await assertFails(send(bob(), "team", "bob", "employee", { bob: serverTimestamp() })); // yourself
    await assertFails(send(bob(), "team", "bob", "employee", { alice: Timestamp.fromMillis(Date.now() + 86_400_000) }));
    await assertFails(send(bob(), "team", "bob", "employee", { everyone: serverTimestamp() })); // admins only
    await assertSucceeds(send(admin(), "team", "boss", "admin", { everyone: serverTimestamp() }));
    await assertFails(send(acme(), "client_acme", "acme", "client", { bob: serverTimestamp() })); // not in this room
    // Not without a new message, and nobody can wipe someone else's mention.
    await assertFails(updateDoc(doc(bob(), "conversations/team"), { "mentionedAt.alice": serverTimestamp() }));
    await assertFails(
      updateDoc(doc(bob(), "conversations/team"), {
        "mentionedAt.alice": deleteField(),
        lastMessage: "x",
        lastMessageAt: serverTimestamp(),
        lastSenderId: "bob",
      }),
    );
  });
});

describe("lastMention (mention pop-up)", () => {
  const nameOf = (uid: string) => (uid === "acme" ? "Acme Ltd" : "x");
  const roleOf = (uid: string) => (uid === "boss" ? "admin" : uid === "acme" ? "client" : "employee");

  /**
   * Sends a message mentioning `mentions` the way lib/chat.ts does: message + mentionedAt +
   * lastMention + lastMentionId in one batch. `tweak` edits the lastMention entry per key.
   */
  const send = (
    db: Db,
    cid: string,
    senderId: string,
    mentions: string[],
    opts: {
      lastMentionKeys?: string[];
      /** Mentioned people that get NO mentionedAt write. */
      skipMentionedAt?: string[];
      tweak?: (e: Record<string, unknown>) => Record<string, unknown>;
      /** Only tweak this key's entry (default: all). */
      tweakKey?: string;
      msgId?: string;
    } = {},
  ) => {
    const msgRef = opts.msgId ? doc(db, `conversations/${cid}/messages/${opts.msgId}`) : doc(collection(db, `conversations/${cid}/messages`));
    const entry = { by: senderId, byName: nameOf(senderId), text: "hey @x", messageId: msgRef.id, at: serverTimestamp() };
    const b = writeBatch(db);
    b.update(doc(db, `conversations/${cid}`), {
      lastMessage: "hey @x",
      lastMessageAt: serverTimestamp(),
      lastSenderId: senderId,
      lastMentionId: msgRef.id,
      ...Object.fromEntries(
        mentions.filter((m) => !opts.skipMentionedAt?.includes(m)).map((m) => [`mentionedAt.${m}`, serverTimestamp()]),
      ),
      ...Object.fromEntries(
        (opts.lastMentionKeys ?? mentions).map((m) => [
          `lastMention.${m}`,
          opts.tweak && (!opts.tweakKey || opts.tweakKey === m) ? opts.tweak(entry) : entry,
        ]),
      ),
    });
    b.set(msgRef, { ...msg(senderId, nameOf(senderId), roleOf(senderId)), mentions });
    return b.commit();
  };

  test("a valid mention is allowed (Team and client room)", async () => {
    await assertSucceeds(send(bob(), "team", "bob", ["alice"]));
    await assertSucceeds(send(acme(), "client_acme", "acme", ["alice", "boss"]));
    await assertSucceeds(send(alice(), "client_acme", "alice", ["acme"]));
    await assertSucceeds(send(admin(), "team", "boss", ["everyone"]));
    const snap = await getDoc(doc(alice(), "conversations/team"));
    assert.equal(snap.get("lastMention.alice.by"), "bob");
  });

  test("a faked sender, time or message is denied", async () => {
    await assertFails(send(bob(), "team", "bob", ["alice"], { tweak: (e) => ({ ...e, by: "boss" }) }));
    await assertFails(send(bob(), "team", "bob", ["alice"], { tweak: (e) => ({ ...e, at: Timestamp.fromMillis(Date.now() + 86_400_000) }) }));
    await assertFails(send(bob(), "team", "bob", ["alice"], { tweak: (e) => ({ ...e, messageId: "someOtherMessage" }) }));
    await assertFails(send(bob(), "team", "bob", ["alice"], { tweak: (e) => ({ ...e, text: "x".repeat(121) }) }));
    await assertFails(send(bob(), "team", "bob", ["alice"], { tweak: (e) => ({ ...e, extra: true }) }));
    // One honest entry and one forged one in the same write.
    await assertFails(send(bob(), "team", "bob", ["alice", "boss"], { tweakKey: "boss", tweak: (e) => ({ ...e, by: "boss" }) }));
    await assertFails(send(bob(), "team", "bob", ["alice", "boss"], { tweakKey: "boss", tweak: (e) => ({ ...e, text: "other" }) }));
  });

  test("only people the message mentions, never yourself, @everyone admins only", async () => {
    // lastMention for someone the message doesn't mention.
    await assertFails(send(bob(), "team", "bob", ["alice"], { lastMentionKeys: ["alice", "boss"] }));
    await assertFails(send(bob(), "team", "bob", ["bob"]));
    // Even when the self-mention sneaks past mentionedAt.
    await assertFails(send(bob(), "team", "bob", ["alice", "bob"], { skipMentionedAt: ["bob"] }));
    await assertFails(send(bob(), "team", "bob", ["everyone"]));
  });

  test("someone outside the client room is denied", async () => {
    // bob isn't a member of client_acme: neither as a mention nor as a sneaked-in lastMention key.
    await assertFails(send(acme(), "client_acme", "acme", ["bob"]));
    await assertFails(send(acme(), "client_acme", "acme", ["alice"], { lastMentionKeys: ["alice", "bob"] }));
    // The message mentions bob too, but only alice gets mentionedAt: lastMention.bob is still refused.
    await assertFails(send(acme(), "client_acme", "acme", ["alice", "bob"], { skipMentionedAt: ["bob"] }));
  });

  test("1:1 chats can't carry mentions", async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `conversations/${DM}`), {
        type: "direct", members: ["alice", "bob"], memberInfo: {}, lastMessage: "", lastSenderId: "alice",
      }),
    );
    await assertFails(send(alice(), DM, "alice", ["bob"]));
  });

  test("not without a new message of mine, and no wiping entries", async () => {
    // Pointing lastMentionId back at a message that already exists (an old one) is denied.
    await assertSucceeds(send(bob(), "team", "bob", ["alice"], { msgId: "old1" }));
    await assertSucceeds(send(bob(), "team", "bob", ["alice"], { msgId: "new2" }));
    await assertFails(
      updateDoc(doc(bob(), "conversations/team"), {
        lastMessage: "x", lastMessageAt: serverTimestamp(), lastSenderId: "bob", lastMentionId: "old1",
        "mentionedAt.alice": serverTimestamp(),
        "lastMention.alice": { by: "bob", byName: "x", text: "x", messageId: "old1", at: serverTimestamp() },
      }),
    );
    // Without a message at all.
    await assertFails(
      updateDoc(doc(bob(), "conversations/team"), {
        "lastMention.alice": { by: "bob", byName: "x", text: "x", messageId: "nope", at: serverTimestamp() },
      }),
    );
    await assertFails(
      updateDoc(doc(bob(), "conversations/team"), {
        lastMessage: "x", lastMessageAt: serverTimestamp(), lastSenderId: "bob", "lastMention.alice": deleteField(),
      }),
    );
  });
});

describe("typing", () => {
  test("own key only, server time only", async () => {
    await assertSucceeds(updateDoc(doc(alice(), "conversations/team"), { "typing.alice": serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice(), "conversations/team"), { "typing.alice": deleteField() }));
    await assertFails(updateDoc(doc(alice(), "conversations/team"), { "typing.bob": serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "conversations/team"), { "typing.alice": Timestamp.fromMillis(Date.now() + 60_000) }));
    await assertFails(updateDoc(doc(bob(), "conversations/client_acme"), { "typing.bob": serverTimestamp() })); // not in the room
    await assertSucceeds(updateDoc(doc(acme(), "conversations/client_acme"), { "typing.acme": serverTimestamp() }));
  });
});

describe("replyTo", () => {
  const reply = (r: unknown) => ({ ...msg("bob", "x", "employee"), replyTo: r });
  test("quoted reply shape and size", async () => {
    const team = collection(bob(), "conversations/team/messages");
    await assertSucceeds(addDoc(team, reply({ id: "m1", senderName: "Alice", text: "hello" })));
    await assertSucceeds(addDoc(team, reply(null)));
    await assertFails(addDoc(team, reply({ id: "m1", senderName: "Alice", text: "x".repeat(141) })));
    await assertFails(addDoc(team, reply({ id: "m1", senderName: "Alice", text: "hi", html: "<b>" })));
    await assertFails(addDoc(team, reply({ id: "m1", text: "hi" })));
    await assertFails(addDoc(team, reply("m1")));
  });
});

/* ---------------- deleting messages & clearing chats ---------------- */

describe("delete & clear", () => {
  const HOUR = 3_600_000;
  const seedMsg = (path: string, senderId: string, ageMs = 60_000, extra: Record<string, unknown> = {}) =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), path), {
        senderId,
        senderName: "x",
        senderRole: senderId === "boss" ? "admin" : senderId === "acme" ? "client" : "employee",
        text: "original",
        createdAt: Timestamp.fromMillis(Date.now() - ageMs),
        ...extra,
      }),
    );
  const tombstone = (by: string) => ({
    text: "",
    deleted: true,
    deletedAt: serverTimestamp(),
    deletedBy: by,
    mentions: deleteField(),
    replyTo: deleteField(),
  });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `conversations/${DM}`), {
        type: "direct",
        members: ["alice", "bob"],
        lastMessage: "original",
        lastSenderId: "alice",
        lastMessageAt: Timestamp.now(),
      });
      await updateDoc(doc(ctx.firestore(), "conversations/team"), { lastMessage: "original", lastSenderId: "alice" });
    });
    await seedMsg("conversations/team/messages/byBob", "bob");
    await seedMsg("conversations/team/messages/byAlice", "alice", 60_000, { mentions: ["bob"], replyTo: { id: "x", senderName: "B", text: "q" } });
    await seedMsg("conversations/team/messages/oldAlice", "alice", 49 * HOUR);
    await seedMsg("conversations/client_acme/messages/byAcme", "acme");
    await seedMsg(`conversations/${DM}/messages/dmAlice`, "alice");
  });

  test("delete for me: any message, only my own uid, undo works", async () => {
    const m = (db: Db) => doc(db, "conversations/team/messages/byBob");
    await assertSucceeds(updateDoc(m(alice()), { hiddenFor: arrayUnion("alice") })); // someone else's message
    await assertFails(updateDoc(m(alice()), { hiddenFor: arrayUnion("bob") })); // someone else's uid
    await assertFails(updateDoc(m(alice()), { hiddenFor: ["alice", "bob"] }));
    await assertSucceeds(updateDoc(m(bob()), { hiddenFor: arrayUnion("bob") })); // and the sender too
    await assertSucceeds(updateDoc(m(alice()), { hiddenFor: arrayRemove("alice") })); // undo
    await assertFails(updateDoc(m(alice()), { hiddenFor: arrayRemove("bob") })); // can't un-hide for others
    await assertFails(updateDoc(m(acme()), { hiddenFor: arrayUnion("acme") })); // not in the Team room
    await assertSucceeds(updateDoc(doc(alice(), `conversations/${DM}/messages/dmAlice`), { hiddenFor: arrayUnion("alice") }));
    await assertFails(updateDoc(doc(admin(), `conversations/${DM}/messages/dmAlice`), { hiddenFor: arrayUnion("boss") }));
  });

  test("delete for everyone: my own message within 48 h", async () => {
    await assertSucceeds(updateDoc(doc(alice(), "conversations/team/messages/byAlice"), tombstone("alice")));
    // already a tombstone: can't be deleted for everyone again (delete for me still works)
    await assertFails(updateDoc(doc(alice(), "conversations/team/messages/byAlice"), tombstone("alice")));
    await assertSucceeds(updateDoc(doc(alice(), "conversations/team/messages/byAlice"), { hiddenFor: arrayUnion("alice") }));
    await assertFails(updateDoc(doc(alice(), "conversations/team/messages/oldAlice"), tombstone("alice"))); // > 48 h
    await assertFails(updateDoc(doc(alice(), "conversations/team/messages/byBob"), tombstone("alice"))); // not mine
    await assertSucceeds(updateDoc(doc(alice(), `conversations/${DM}/messages/dmAlice`), tombstone("alice")));
  });

  test("tombstone shape is strict", async () => {
    const m = doc(alice(), "conversations/team/messages/byAlice");
    await assertFails(updateDoc(m, { ...tombstone("alice"), text: "gone" }));
    await assertFails(updateDoc(m, { ...tombstone("bob") }));
    await assertFails(updateDoc(m, { ...tombstone("alice"), deletedAt: Timestamp.now() }));
    await assertFails(updateDoc(m, { ...tombstone("alice"), mentions: ["bob"] })); // must be cleared
    await assertFails(updateDoc(m, { ...tombstone("alice"), senderName: "Someone" }));
  });

  test("admins moderate Team and client rooms, never someone's DM", async () => {
    await assertSucceeds(updateDoc(doc(admin(), "conversations/team/messages/byBob"), tombstone("boss")));
    await assertSucceeds(updateDoc(doc(admin(), "conversations/team/messages/oldAlice"), tombstone("boss"))); // no time limit
    await assertSucceeds(updateDoc(doc(admin(), "conversations/client_acme/messages/byAcme"), tombstone("boss")));
    await assertFails(updateDoc(doc(admin(), `conversations/${DM}/messages/dmAlice`), tombstone("boss")));
    await assertFails(updateDoc(doc(bob(), "conversations/client_acme/messages/byAcme"), tombstone("bob")));
  });

  test("editing a message's text is never allowed", async () => {
    await assertFails(updateDoc(doc(alice(), "conversations/team/messages/byAlice"), { text: "edited" }));
    await assertFails(updateDoc(doc(bob(), "conversations/team/messages/byBob"), { text: "edited" }));
    await assertFails(updateDoc(doc(admin(), `conversations/${DM}/messages/dmAlice`), { text: "edited" }));
  });

  test("latest-message preview after delete for everyone", async () => {
    // Not someone else's latest message (alice sent it, so bob can't rewrite the preview).
    await assertFails(updateDoc(doc(bob(), `conversations/${DM}`), { lastMessage: "This message was deleted" }));
    const db = alice();
    const b = writeBatch(db);
    b.update(doc(db, `conversations/${DM}/messages/dmAlice`), tombstone("alice"));
    b.update(doc(db, `conversations/${DM}`), { lastMessage: "This message was deleted" });
    await assertSucceeds(b.commit());
    // Only that fixed text.
    await assertFails(updateDoc(doc(alice(), `conversations/${DM}`), { lastMessage: "something else" }));
  });

  test("clear chat: only my own clearedAt, at server time", async () => {
    await assertSucceeds(updateDoc(doc(alice(), "conversations/team"), { "clearedAt.alice": serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "conversations/team"), { "clearedAt.bob": serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "conversations/team"), { "clearedAt.alice": Timestamp.fromMillis(0) }));
    await assertSucceeds(updateDoc(doc(acme(), "conversations/client_acme"), { "clearedAt.acme": serverTimestamp() }));
    await assertFails(updateDoc(doc(bob(), "conversations/client_acme"), { "clearedAt.bob": serverTimestamp() })); // not a member
    await assertSucceeds(updateDoc(doc(bob(), `conversations/${DM}`), { "clearedAt.bob": serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), `conversations/${DM}`), { "clearedAt.boss": serverTimestamp() })); // DMs stay private
  });

  test("delete chat (1:1): hiddenFor only myself, only in DMs", async () => {
    await assertSucceeds(
      updateDoc(doc(alice(), `conversations/${DM}`), { "clearedAt.alice": serverTimestamp(), hiddenFor: arrayUnion("alice") }),
    );
    await assertFails(updateDoc(doc(alice(), `conversations/${DM}`), { hiddenFor: arrayUnion("bob") }));
    await assertSucceeds(updateDoc(doc(alice(), `conversations/${DM}`), { hiddenFor: arrayRemove("alice") }));
    await assertFails(updateDoc(doc(alice(), "conversations/team"), { hiddenFor: arrayUnion("alice") }));
  });

  test("hard deletes stay admin-only outside DMs", async () => {
    await assertFails(deleteDoc(doc(alice(), "conversations/team/messages/byAlice")));
    await assertSucceeds(deleteDoc(doc(admin(), "conversations/team/messages/byBob")));
    await assertFails(deleteDoc(doc(admin(), `conversations/${DM}/messages/dmAlice`)));
  });
});

/* ---------------- update requests ("Ask for update") ---------------- */

describe("updateRequests", () => {
  const waiting = {
    employeeId: "alice",
    requestedBy: "boss",
    requestedAt: Timestamp.now(),
    status: "waiting",
    response: "",
    answeredAt: null,
    source: "manual",
  };
  const answer = (response: string) => ({ status: "answered", response, answeredAt: serverTimestamp() });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "updateRequests/r1"), waiting);
      await setDoc(doc(ctx.firestore(), "updateRequests/done"), { ...waiting, status: "answered", response: "x", answeredAt: Timestamp.now() });
    });
  });

  test("admins create, read and manage; employees and clients can't create", async () => {
    await assertSucceeds(setDoc(doc(admin(), "updateRequests/new"), { ...waiting, requestedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(admin(), "updateRequests/r1"), { status: "cancelled" }));
    await assertSucceeds(getDocs(query(collection(admin(), "updateRequests"), where("status", "==", "waiting"))));
    await assertFails(setDoc(doc(alice(), "updateRequests/mine"), { ...waiting, requestedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(acme(), "updateRequests/c"), waiting));
  });

  test("employees read only their own; clients nothing", async () => {
    await assertSucceeds(getDoc(doc(alice(), "updateRequests/r1")));
    await assertSucceeds(getDocs(query(collection(alice(), "updateRequests"), where("employeeId", "==", "alice"), where("status", "==", "waiting"))));
    await assertFails(getDoc(doc(bob(), "updateRequests/r1")));
    await assertFails(getDocs(query(collection(bob(), "updateRequests"), where("status", "==", "waiting"))));
    await assertFails(getDoc(doc(acme(), "updateRequests/r1")));
  });

  test("employee answers their own waiting request, and only that", async () => {
    await assertFails(updateDoc(doc(bob(), "updateRequests/r1"), answer("not mine")));
    await assertFails(updateDoc(doc(alice(), "updateRequests/r1"), answer("")));
    await assertFails(updateDoc(doc(alice(), "updateRequests/r1"), answer("x".repeat(2001))));
    await assertFails(updateDoc(doc(alice(), "updateRequests/r1"), { ...answer("ok"), answeredAt: Timestamp.now() }));
    await assertFails(updateDoc(doc(alice(), "updateRequests/r1"), { ...answer("ok"), source: "auto" }));
    await assertFails(updateDoc(doc(alice(), "updateRequests/r1"), { status: "cancelled" }));
    await assertFails(updateDoc(doc(alice(), "updateRequests/done"), answer("again")));
    await assertSucceeds(updateDoc(doc(alice(), "updateRequests/r1"), answer("Working on the checkout page")));
  });

  test("settings are admin-only", async () => {
    await assertSucceeds(setDoc(doc(admin(), "settings/updateRequests"), { enabled: true }));
    await assertFails(getDoc(doc(alice(), "settings/updateRequests")));
    await assertFails(setDoc(doc(alice(), "settings/updateRequests"), { enabled: false }));
  });
});

/* ---------------- notification prefs & push tokens ---------------- */

describe("notificationPrefs & fcmTokens", () => {
  const prefs = { volume: 0.8, cabin: true, update: true, messages: true, mentions: false, muted: ["team"] };
  test("own prefs with the right shape", async () => {
    await assertSucceeds(updateDoc(doc(alice(), "users/alice"), { notificationPrefs: prefs }));
    await assertSucceeds(updateDoc(doc(acme(), "users/acme"), { notificationPrefs: prefs }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { notificationPrefs: { ...prefs, volume: 2 } }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { notificationPrefs: { ...prefs, cabin: "yes" } }));
    await assertFails(updateDoc(doc(alice(), "users/alice"), { notificationPrefs: { ...prefs, role: "admin" } }));
    await assertFails(updateDoc(doc(bob(), "users/alice"), { notificationPrefs: prefs }));
  });
  test("push tokens: only your own", async () => {
    const tok = { createdAt: serverTimestamp(), lastSeenAt: serverTimestamp(), platform: "android", userAgent: "test" };
    await assertSucceeds(setDoc(doc(alice(), "users/alice/fcmTokens/tokenA"), tok));
    await assertFails(setDoc(doc(bob(), "users/alice/fcmTokens/tokenB"), tok));
    await assertFails(setDoc(doc(alice(), "users/alice/fcmTokens/tokenC"), { ...tok, extra: 1 }));
    await assertFails(getDocs(collection(bob(), "users/alice/fcmTokens")));
    const saved = await getDoc(doc(alice(), "users/alice/fcmTokens/tokenA"));
    await assertSucceeds(setDoc(doc(alice(), "users/alice/fcmTokens/tokenA"), { ...tok, createdAt: saved.data()!.createdAt }));
    await assertFails(setDoc(doc(alice(), "users/alice/fcmTokens/tokenD"), { ...tok, lastSeenAt: new Date(0) }));
    await assertFails(setDoc(doc(alice(), "users/alice/fcmTokens/tokenE"), { ...tok, platform: "unknown" }));
    await assertSucceeds(deleteDoc(doc(alice(), "users/alice/fcmTokens/tokenA")));
  });
});

/* ---------------- attachments ---------------- */

describe("attachments", () => {
  const att = (path: string, extra: Record<string, unknown> = {}) => ({
    kind: "image",
    path,
    name: "photo.webp",
    size: 120_000,
    mime: "image/webp",
    width: 1600,
    height: 1200,
    blur: "data:image/jpeg;base64,AAAA",
    ...extra,
  });
  const withAtts = (id: string, atts: unknown[], text = "") => ({
    ...msg("bob", "x", "employee"),
    text,
    attachments: atts,
    hasAttachments: true,
    _id: id,
  });
  const put = (id: string, data: Record<string, unknown>) => {
    const { _id, ...rest } = data as { _id?: string };
    void _id;
    return setDoc(doc(bob(), `conversations/team/messages/${id}`), rest);
  };

  test("photo with an empty caption, in my own folder for this message", async () => {
    await assertSucceeds(put("m1", withAtts("m1", [att("chat/team/bob/m1/0-photo.webp")])));
    await assertSucceeds(
      put("m2", withAtts("m2", [att("chat/team/bob/m2/0-report.pdf", { kind: "file", name: "report.pdf", mime: "application/pdf", pages: 3, blur: undefined })].map(clean), "Here it is")),
    );
  });

  test("wrong folder, wrong message, too many, bad shapes", async () => {
    await assertFails(put("m3", { ...msg("bob", "x", "employee"), text: "" })); // empty text, no attachments
    await assertFails(put("m4", withAtts("m4", [att("chat/team/alice/m4/0-photo.webp")]))); // someone else's folder
    await assertFails(put("m5", withAtts("m5", [att("chat/team/bob/other/0-photo.webp")]))); // another message
    await assertFails(put("m6", withAtts("m6", [att("chat/dm_alice_bob/bob/m6/0-photo.webp")]))); // another room
    await assertFails(put("m7", withAtts("m7", Array.from({ length: 11 }, (_, i) => att(`chat/team/bob/m7/${i}-p.webp`)))));
    await assertFails(put("m8", withAtts("m8", [att("chat/team/bob/m8/0-p.webp", { kind: "video" })])));
    await assertFails(put("m9", withAtts("m9", [att("chat/team/bob/m9/0-p.webp", { mime: "application/pdf" })]))); // image kind, not an image
    await assertFails(put("m10", withAtts("m10", [att("chat/team/bob/m10/0-p.webp", { url: "https://x" })]))); // no URLs
    await assertFails(put("m11", withAtts("m11", [att("chat/team/bob/m11/0-p.webp", { size: 11 * 1024 * 1024 })])));
    await assertFails(put("m12", { ...msg("bob", "x", "employee"), hasAttachments: true }));
  });

  test("documents have allowlisted MIME, bounded size, safe paths and typed optional metadata", async () => {
    for (const [id, extra] of Object.entries({
      docExecutable: { kind: "file", mime: "application/x-msdownload" },
      docHtml: { kind: "file", mime: "text/html" },
      docImageMime: { kind: "file", mime: "image/webp" },
      docHuge: { kind: "file", mime: "application/pdf", size: 25 * 1024 * 1024 + 1 },
      badWidth: { width: "1600" },
      badPath: { path: "chat/team/bob/badPath/../x.webp" },
    })) await assertFails(put(id, withAtts(id, [att(`chat/team/bob/${id}/0-file.pdf`, extra)])));
    await assertSucceeds(put("docMax", withAtts("docMax", [att("chat/team/bob/docMax/0-file.pdf", { kind: "file", mime: "application/pdf", size: 25 * 1024 * 1024 })])));
  });

  test("delete for everyone clears the attachments too", async () => {
    await assertSucceeds(put("m13", withAtts("m13", [att("chat/team/bob/m13/0-photo.webp")])));
    const tomb = { text: "", deleted: true, deletedAt: serverTimestamp(), deletedBy: "bob", mentions: deleteField(), replyTo: deleteField() };
    await assertFails(updateDoc(doc(bob(), "conversations/team/messages/m13"), tomb)); // attachments still there
    await assertSucceeds(
      updateDoc(doc(bob(), "conversations/team/messages/m13"), { ...tomb, attachments: deleteField(), hasAttachments: deleteField() }),
    );
  });

  test("image thumbnails are bounded raster previews, with no remote URL or document preview", async () => {
    await assertSucceeds(put("thumbOk", withAtts("thumbOk", [att("chat/team/bob/thumbOk/photo.webp", { thumbnail: "data:image/webp;base64,AAAA" })])));
    const invalid = ["https://outside.test/photo.jpg", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,AAAA", "data:image/jpeg;base64," + "A".repeat(10000), 123];
    for (const [i, thumbnail] of invalid.entries()) {
      const id = `thumbBad${i}`;
      await assertFails(put(id, withAtts(id, [att(`chat/team/bob/${id}/photo.webp`, { thumbnail })])));
    }
    await assertFails(put("thumbDoc", withAtts("thumbDoc", [att("chat/team/bob/thumbDoc/report.pdf", {
      kind: "file", mime: "application/pdf", thumbnail: "data:image/jpeg;base64,AAAA",
    })])));
  });

  test("multiple photo thumbnails preserve the existing supported attachment count", async () => {
    await assertSucceeds(put("thumbPair", withAtts("thumbPair", Array.from({ length: 2 }, (_, i) =>
      att(`chat/team/bob/thumbPair/${i}-photo.webp`, { thumbnail: "data:image/webp;base64,AAAA" })))));
  });
});

function clean<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}


describe("conversation delivery and read markers", () => {
  for (const field of ["lastDelivered", "lastRead"]) {
    test(`${field}: own server time only, preserving other members`, async () => {
      await assertSucceeds(updateDoc(doc(bob(), "conversations/team"), { [`${field}.bob`]: serverTimestamp() }));
      await assertSucceeds(updateDoc(doc(alice(), "conversations/team"), { [`${field}.alice`]: serverTimestamp() }));
      await assertFails(updateDoc(doc(alice(), "conversations/team"), { [`${field}.bob`]: serverTimestamp() }));
      await assertFails(updateDoc(doc(alice(), "conversations/team"), { [`${field}.alice`]: Timestamp.fromMillis(1) }));
      await assertFails(updateDoc(doc(alice(), "conversations/team"), { [field]: { alice: serverTimestamp() } }));
      await assertFails(updateDoc(doc(admin(), "conversations/team"), { [`${field}.alice`]: serverTimestamp() }));
      await assertSucceeds(updateDoc(doc(admin(), "conversations/team"), { [`${field}.boss`]: serverTimestamp() }));
    });
    test(`${field}: client own room only`, async () => {
      await assertSucceeds(updateDoc(doc(acme(), "conversations/client_acme"), { [`${field}.acme`]: serverTimestamp() }));
      await assertFails(updateDoc(doc(acme(), "conversations/team"), { [`${field}.acme`]: serverTimestamp() }));
      await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "conversations/client_other"), { type: "client", members: ["other", "bob"] }));
      await assertFails(updateDoc(doc(acme(), "conversations/client_other"), { [`${field}.acme`]: serverTimestamp() }));
    });
  }
});


describe("projects privacy and projections", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "projects/p1"), { name: "Internal project", leadIds: ["alice"], memberIds: ["alice"], accessIds: ["alice"], clientId: "acme", clientVisible: true });
      await setDoc(doc(db, "projectSummaries/p1"), { name: "Project card", accessIds: ["alice"] });
      await setDoc(doc(db, "clientProjects/p1"), { name: "Client summary", clientId: "acme", clientVisible: true });
      await setDoc(doc(db, "clientProjects/other"), { name: "Other", clientId: "other", clientVisible: true });
      await setDoc(doc(db, "clientProjects/hidden"), { clientId: "acme", clientVisible: false });
      await setDoc(doc(db, "projects/p1/activity/a1"), { text: "Internal note" });
    });
  });
  test("members and admins read details; non-members and clients only their safe projections", async () => {
    await assertSucceeds(getDoc(doc(alice(), "projects/p1")));
    await assertSucceeds(getDoc(doc(admin(), "projects/p1")));
    await assertFails(getDoc(doc(bob(), "projects/p1")));
    await assertFails(getDoc(doc(acme(), "projects/p1")));
    await assertSucceeds(getDoc(doc(bob(), "projectSummaries/p1")));
    await assertSucceeds(getDoc(doc(acme(), "clientProjects/p1")));
    await assertFails(getDoc(doc(acme(), "clientProjects/other")));
    await assertFails(getDoc(doc(acme(), "clientProjects/hidden")));
    await assertFails(getDoc(doc(acme(), "projects/p1/activity/a1")));
    await assertFails(getDoc(doc(bob(), "projects/p1/activity/a1")));
    await assertSucceeds(getDoc(doc(alice(), "projects/p1/activity/a1")));
  });
  test("project tasks, files and linked updates stay internal to the team", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "tasks/projectTask"), { title: "Internal task", assignedTo: "bob", projectId: "p1", status: "pending" });
      await setDoc(doc(ctx.firestore(), "projects/p1/files/file1"), { path: "projects/p1/alice/m1/file.pdf" });
    });
    await assertSucceeds(getDocs(query(collection(alice(), "tasks"), where("projectId", "==", "p1"))));
    await assertFails(getDoc(doc(acme(), "tasks/projectTask")));
    await assertSucceeds(getDoc(doc(alice(), "projects/p1/files/file1")));
    await assertFails(getDoc(doc(bob(), "projects/p1/files/file1")));
    await assertFails(getDoc(doc(acme(), "projects/p1/files/file1")));
    await assertFails(updateDoc(doc(bob(), "tasks/projectTask"), { status: "done", updatedAt: serverTimestamp(), completedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(alice(), `dailyUpdates/alice_${today}`), { employeeId: "alice", date: today, content: "Project work", projectId: "p1", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(bob(), `dailyUpdates/bob_${today}`), { employeeId: "bob", date: today, content: "No access", projectId: "p1", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });

  test("server-only project writes, settings and projections; directory toggle enforced", async () => {
    await assertFails(updateDoc(doc(alice(), "projects/p1"), { name: "Changed" }));
    await assertFails(updateDoc(doc(admin(), "projects/p1"), { name: "Changed" }));
    await assertFails(updateDoc(doc(admin(), "projectSummaries/p1"), { name: "Changed" }));
    await assertFails(setDoc(doc(admin(), "settings/projects"), { employeesCanSeeAll: false }));
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "settings/projects"), { employeesCanSeeAll: false }));
    await assertFails(getDoc(doc(bob(), "projectSummaries/p1")));
    await assertSucceeds(getDoc(doc(alice(), "projectSummaries/p1")));
    await assertSucceeds(getDoc(doc(bob(), "settings/projects")));
  });
});


describe("private custom groups", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "conversations/group_design"), { type: "group", name: "Design", members: ["alice", "bob"], groupAdmins: ["alice"], memberInfo: { alice: { name: "x" }, bob: { name: "x" } } });
      await setDoc(doc(ctx.firestore(), "conversations/group_design/messages/first"), { senderId: "alice", text: "Private", createdAt: Timestamp.now() });
    });
  });
  test("members read and send; non-members including app admins cannot read or send", async () => {
    await assertSucceeds(getDoc(doc(alice(), "conversations/group_design")));
    await assertSucceeds(getDocs(collection(bob(), "conversations/group_design/messages")));
    await assertSucceeds(addDoc(collection(bob(), "conversations/group_design/messages"), msg("bob", "x", "employee")));
    await assertFails(getDoc(doc(admin(), "conversations/group_design")));
    await assertFails(getDocs(collection(admin(), "conversations/group_design/messages")));
    await assertFails(addDoc(collection(admin(), "conversations/group_design/messages"), msg("boss", "x", "admin")));
    await assertFails(getDoc(doc(acme(), "conversations/group_design")));
    await assertFails(addDoc(collection(acme(), "conversations/group_design/messages"), msg("acme", "Acme Ltd", "client")));
    await assertSucceeds(getDocs(query(collection(alice(), "conversations"), where("members", "array-contains", "alice"))));
    await assertFails(getDocs(query(collection(admin(), "conversations"), where("type", "==", "group"))));
  });
  test("metadata and membership are server-only, even for group and app admins", async () => {
    for (const db of [alice(), bob(), admin()]) {
      await assertFails(updateDoc(doc(db, "conversations/group_design"), { name: "Hacked" }));
      await assertFails(updateDoc(doc(db, "conversations/group_design"), { members: ["alice", "bob", "boss"] }));
      await assertFails(updateDoc(doc(db, "conversations/group_design"), { groupAdmins: ["bob"] }));
    }
    await assertFails(setDoc(doc(alice(), "conversations/group_new"), { type: "group", members: ["alice"], groupAdmins: ["alice"] }));
    await assertSucceeds(updateDoc(doc(alice(), "conversations/group_design"), { "lastDelivered.alice": serverTimestamp(), "lastRead.alice": serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), "conversations/group_design"), { "lastRead.bob": serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), "conversations/group_design"), { "lastRead.boss": serverTimestamp() }));
  });
  test("group attachments and mentions work but cannot target outsiders", async () => {
    await assertSucceeds(setDoc(doc(bob(), "conversations/group_design/messages/upload"), { ...msg("bob", "x", "employee"), text: "", attachments: [{ kind: "file", path: "chat/group_design/bob/upload/report.pdf", name: "report.pdf", size: 50, mime: "application/pdf" }] }));
    await assertSucceeds(addDoc(collection(bob(), "conversations/group_design/messages"), { ...msg("bob", "x", "employee"), mentions: ["alice"] }));
    await assertFails(addDoc(collection(bob(), "conversations/group_design/messages"), { ...msg("bob", "x", "employee"), mentions: ["boss"] }));
    await assertFails(addDoc(collection(bob(), "conversations/group_design/messages"), { ...msg("bob", "x", "employee"), mentions: ["everyone"] }));
  });
  test("removed members lose access; archived groups remain readable but reject new messages", async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "conversations/group_design"), { members: ["alice"], archived: true }));
    await assertFails(getDocs(collection(bob(), "conversations/group_design/messages")));
    await assertSucceeds(getDocs(collection(alice(), "conversations/group_design/messages")));
    await assertFails(addDoc(collection(alice(), "conversations/group_design/messages"), msg("alice", "x", "employee")));
  });
});

describe("content calendar", () => {
  const comment = (byId: string, extra: Record<string, unknown> = {}) => ({
    byId, byName: "x", text: "Looks good", at: serverTimestamp(), kind: "comment", clientVisible: false, ...extra,
  });
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const item = { team: "creative", type: "social_post", title: "Launch", date: today, ownerId: "alice", assigneeIds: ["alice"], status: "idea", checklist: [], repoUrl: "" };
      await setDoc(doc(db, "calendarItems/c1"), { ...item, clientId: "acme", clientVisible: true });
      await setDoc(doc(db, "calendarItems/hidden"), { ...item, clientId: "acme", clientVisible: false });
      await setDoc(doc(db, "calendarItems/other"), { ...item, clientId: "other", clientVisible: true });
      await setDoc(doc(db, "clientCalendar/c1"), { clientId: "acme", clientVisible: true, title: "Launch", date: today });
      await setDoc(doc(db, "clientCalendar/hidden"), { clientId: "acme", clientVisible: false, title: "Hidden", date: today });
      await setDoc(doc(db, "clientCalendar/other"), { clientId: "other", clientVisible: true, title: "Other client", date: today });
      await setDoc(doc(db, "calendarItems/c1/comments/internalNote"), { byId: "alice", byName: "x", text: "Internal", kind: "comment", clientVisible: false, at: Timestamp.now() });
      await setDoc(doc(db, "calendarItems/c1/comments/shared"), { byId: "alice", byName: "x", text: "For Acme", kind: "comment", clientVisible: true, at: Timestamp.now() });
      await setDoc(doc(db, "notifications/alice_n1"), { uid: "alice", kind: "calendar", title: "Due tomorrow", at: Timestamp.now() });
      await setDoc(doc(db, "settings/calendar"), { holidays: [], showPublicHolidays: true });
    });
  });

  test("admins and employees read every item; clients never read the internal docs", async () => {
    await assertSucceeds(getDoc(doc(admin(), "calendarItems/c1")));
    await assertSucceeds(getDoc(doc(alice(), "calendarItems/c1")));
    await assertSucceeds(getDoc(doc(bob(), "calendarItems/hidden"))); // "All" view: the other team, read-only
    await assertSucceeds(getDocs(query(collection(bob(), "calendarItems"), where("team", "==", "creative"))));
    await assertFails(getDoc(doc(acme(), "calendarItems/c1")));
    await assertFails(getDocs(query(collection(acme(), "calendarItems"), where("clientId", "==", "acme"))));
  });

  test("clients read only their own client-visible projection", async () => {
    await assertSucceeds(getDoc(doc(acme(), "clientCalendar/c1")));
    await assertFails(getDoc(doc(acme(), "clientCalendar/other"))); // another client's item
    await assertFails(getDoc(doc(acme(), "clientCalendar/hidden"))); // clientVisible == false
    await assertSucceeds(getDocs(query(collection(acme(), "clientCalendar"), where("clientId", "==", "acme"), where("clientVisible", "==", true))));
    await assertFails(getDocs(query(collection(acme(), "clientCalendar"), where("clientId", "==", "acme"))));
    await assertFails(getDocs(collection(acme(), "clientCalendar")));
    await assertFails(getDoc(doc(alice(), "clientCalendar/c1")));
  });

  test("no direct writes to items or projections, for any role", async () => {
    for (const db of [admin(), alice(), bob(), acme()]) {
      await assertFails(setDoc(doc(db, "calendarItems/new"), { team: "creative", title: "Mine", date: today, ownerId: "alice" }));
      await assertFails(updateDoc(doc(db, "calendarItems/c1"), { status: "published" }));
      await assertFails(deleteDoc(doc(db, "calendarItems/c1")));
      await assertFails(updateDoc(doc(db, "clientCalendar/c1"), { title: "Changed" }));
    }
  });

  test("staff comment as themselves, with bounded text and server time", async () => {
    await assertSucceeds(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice")));
    await assertSucceeds(addDoc(collection(bob(), "calendarItems/c1/comments"), comment("bob", { mentions: ["alice"], clientVisible: true })));
    await assertSucceeds(addDoc(collection(admin(), "calendarItems/c1/comments"), comment("boss")));
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("bob"))); // fake author
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice", { byName: "Boss" })));
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice", { text: "" })));
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice", { text: "x".repeat(2001) })));
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice", { at: Timestamp.fromMillis(0) })));
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice", { kind: "system" })));
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice", { extra: true })));
    await assertFails(addDoc(collection(alice(), "calendarItems/nope/comments"), comment("alice"))); // no such item
  });

  test("comments are append-only", async () => {
    await assertFails(updateDoc(doc(alice(), "calendarItems/c1/comments/internalNote"), { text: "Edited" }));
    await assertFails(deleteDoc(doc(alice(), "calendarItems/c1/comments/internalNote")));
    await assertFails(deleteDoc(doc(admin(), "calendarItems/c1/comments/internalNote")));
  });

  test("clients see and write only client-visible comments on their own visible items", async () => {
    await assertSucceeds(getDoc(doc(acme(), "calendarItems/c1/comments/shared")));
    await assertFails(getDoc(doc(acme(), "calendarItems/c1/comments/internalNote")));
    await assertSucceeds(getDocs(query(collection(acme(), "calendarItems/c1/comments"), where("clientVisible", "==", true))));
    await assertFails(getDocs(collection(acme(), "calendarItems/c1/comments")));
    await assertSucceeds(addDoc(collection(acme(), "calendarItems/c1/comments"), comment("acme", { byName: "Acme Ltd", clientVisible: true })));
    await assertFails(addDoc(collection(acme(), "calendarItems/c1/comments"), comment("acme", { byName: "Acme Ltd", clientVisible: false })));
    await assertFails(addDoc(collection(acme(), "calendarItems/c1/comments"), comment("acme", { byName: "Acme Ltd", clientVisible: true, mentions: ["alice"] })));
    await assertFails(addDoc(collection(acme(), "calendarItems/hidden/comments"), comment("acme", { byName: "Acme Ltd", clientVisible: true })));
    await assertFails(addDoc(collection(acme(), "calendarItems/other/comments"), comment("acme", { byName: "Acme Ltd", clientVisible: true })));
    await assertFails(getDocs(query(collection(acme(), "calendarItems/other/comments"), where("clientVisible", "==", true))));
  });

  test("notifications: read your own only, never written from the browser", async () => {
    await assertSucceeds(getDoc(doc(alice(), "notifications/alice_n1")));
    await assertSucceeds(getDocs(query(collection(alice(), "notifications"), where("uid", "==", "alice"))));
    await assertFails(getDoc(doc(bob(), "notifications/alice_n1")));
    await assertFails(getDocs(collection(bob(), "notifications")));
    await assertFails(setDoc(doc(alice(), "notifications/alice_n2"), { uid: "alice", title: "Fake" }));
    await assertFails(setDoc(doc(admin(), "notifications/bob_n2"), { uid: "bob", title: "Fake" }));
  });

  test("holiday settings: staff read, nobody writes directly", async () => {
    await assertSucceeds(getDoc(doc(alice(), "settings/calendar")));
    await assertSucceeds(getDoc(doc(admin(), "settings/calendar")));
    await assertFails(getDoc(doc(acme(), "settings/calendar")));
    await assertFails(setDoc(doc(admin(), "settings/calendar"), { holidays: [] }));
    await assertFails(setDoc(doc(alice(), "settings/calendar"), { holidays: [] }));
  });

  test("nobody sets their own calendar teams", async () => {
    await assertFails(updateDoc(doc(alice(), "users/alice"), { teams: ["creative", "development"] }));
  });

  test("banned employees lose calendar access", async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "users/alice"), { status: "banned" }));
    await assertFails(getDoc(doc(alice(), "calendarItems/c1")));
    await assertFails(addDoc(collection(alice(), "calendarItems/c1/comments"), comment("alice")));
  });
});
