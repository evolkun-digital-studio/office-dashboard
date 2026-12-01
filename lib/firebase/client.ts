"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager, type Firestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

let app: FirebaseApp | undefined;
let firestore: Firestore | undefined;

function firebaseApp(): FirebaseApp {
  if (!app) app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return app;
}

export function clientAuth(): Auth {
  return getAuth(firebaseApp());
}

export function db(): Firestore {
  if (!firestore) {
    // The SDK falls back to memory if IndexedDB exists but cannot be opened
    // (private browsing/quota). Avoid persistence entirely during server rendering.
    const persistent = typeof window !== "undefined" && typeof indexedDB !== "undefined";
    firestore = initializeFirestore(firebaseApp(), {
      localCache: persistent
        ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
        : memoryLocalCache(),
    });
  }
  return firestore;
}

/** For the messaging service worker and FCM. */
export function getFirebaseApp(): FirebaseApp {
  return firebaseApp();
}

export const publicFirebaseConfig = firebaseConfig;
