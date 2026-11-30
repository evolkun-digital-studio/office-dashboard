/**
 * Optional legacy Firebase Storage lockdown test. Chat files now use Supabase.
 * Runs against the Storage + Firestore emulators:
 *   npm run test:storage
 */
import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";

let env: RulesTestEnvironment;
const hostPort = (v: string | undefined, port: number) => {
  const [host, p] = (v ?? `127.0.0.1:${port}`).split(":");
  return { host, port: Number(p) };
};

const as = (uid: string, role: string) => env.authenticatedContext(uid, { role }).storage();
const admin = () => as("boss", "admin");
const alice = () => as("alice", "employee");
const bob = () => as("bob", "employee");
const carol = () => as("carol", "employee");
const acme = () => as("acme", "client");

const bytes = (n: number) => new Uint8Array(n);
const upload = (s: ReturnType<typeof admin>, path: string, size = 1000, contentType = "image/webp"): Promise<unknown> =>
  new Promise((resolve, reject) => s.ref(path).put(bytes(size), { contentType }).then(resolve, reject));

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-office",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), ...hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8080) },
    storage: { rules: readFileSync("storage.rules", "utf8"), ...hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 9199) },
  });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.clearStorage();
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const user = (role: string, status = "active") => ({ name: "x", role, status });
    await setDoc(doc(db, "users/boss"), user("admin"));
    await setDoc(doc(db, "users/alice"), user("employee"));
    await setDoc(doc(db, "users/bob"), user("employee"));
    await setDoc(doc(db, "users/carol"), user("employee", "banned"));
    await setDoc(doc(db, "users/acme"), user("client"));
    await setDoc(doc(db, "conversations/client_acme"), { type: "client", members: ["acme", "alice"] });
    await ctx.storage().ref("chat/team/bob/m1/0-a.webp").put(bytes(10), { contentType: "image/webp" });
    await ctx.storage().ref("chat/dm_alice_bob/bob/m2/0-a.webp").put(bytes(10), { contentType: "image/webp" });
    await ctx.storage().ref("chat/client_acme/acme/m3/0-a.pdf").put(bytes(10), { contentType: "application/pdf" });
  });
});

describe("legacy Firebase Storage is disabled", () => {
  test("all roles are denied reads, uploads and deletes", async () => {
    for (const storage of [admin(), alice(), bob(), acme()]) {
      const path = "chat/team/bob/m1/0-a.webp";
      await assertFails(storage.ref(path).getMetadata());
      await assertFails(upload(storage, "chat/team/alice/m9/0-p.webp"));
      await assertFails(storage.ref(path).delete());
    }
  });
});
