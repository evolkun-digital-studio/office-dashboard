/**
 * One-time seed: creates the first admin account and the default job roles.
 *
 *   npm run create-admin -- --login boss --password "a-strong-password" --name "Your Name"
 *
 * Reads FIREBASE_ADMIN_* from .env.local (loaded by `tsx --env-file`).
 * Safe to re-run: if the login already exists it is promoted to admin.
 */
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const LOGIN_DOMAIN = "office.local";
const DEFAULT_JOB_ROLES = [
  "Full Stack Developer",
  "Frontend Developer",
  "Backend Developer",
  "SEO Specialist",
  "Graphic Designer",
  "Video Editor",
  "Content Writer",
  "Social Media Manager",
  "UI/UX Designer",
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const loginId = (arg("login") ?? "admin").trim().toLowerCase();
  const password = arg("password");
  const name = arg("name") ?? "Admin";

  if (!password || password.length < 8) {
    console.error('Usage: npm run create-admin -- --login boss --password "min-8-chars" --name "Your Name"');
    process.exit(1);
  }

  const { FIREBASE_ADMIN_PROJECT_ID: projectId, FIREBASE_ADMIN_CLIENT_EMAIL: clientEmail } = process.env;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) {
    console.error("Missing FIREBASE_ADMIN_* variables. Fill in .env.local first.");
    process.exit(1);
  }

  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  const auth = getAuth();
  const db = getFirestore();
  const email = loginId.includes("@") ? loginId : `${loginId}@${LOGIN_DOMAIN}`;

  let uid: string;
  try {
    const existing = await auth.getUserByEmail(email);
    uid = existing.uid;
    await auth.updateUser(uid, { password, displayName: name, disabled: false });
    console.log(`User ${email} already existed — promoting to admin and resetting password.`);
  } catch (err: unknown) {
    if ((err as { code?: string }).code !== "auth/user-not-found") throw err;
    const user = await auth.createUser({ email, password, displayName: name, emailVerified: true });
    uid = user.uid;
    console.log(`Created ${email}`);
  }

  await auth.setCustomUserClaims(uid, { role: "admin" });
  await db.collection("users").doc(uid).set(
    {
      name,
      loginId,
      role: "admin",
      jobRole: "Admin",
      status: "active",
      online: false,
      lastSeen: null,
      sessionVersion: 0,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  const roles = await db.collection("jobRoles").limit(1).get();
  if (roles.empty) {
    const batch = db.batch();
    for (const r of DEFAULT_JOB_ROLES) batch.set(db.collection("jobRoles").doc(), { name: r });
    await batch.commit();
    console.log(`Seeded ${DEFAULT_JOB_ROLES.length} job roles.`);
  }

  console.log(`\nDone. Sign in at /login with login ID "${loginId}".`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
