"use client";

let registration: Promise<ServiceWorkerRegistration> | undefined;

/** One registration shared by the app shell and Firebase Messaging. */
export function registerOfficeWorker(): Promise<ServiceWorkerRegistration> {
  if (process.env.NODE_ENV !== "production") return Promise.reject(new Error("Push is available in the production app."));
  if (!("serviceWorker" in navigator)) return Promise.reject(new Error("Service workers are not supported in this browser."));
  if (!registration) {
    registration = navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(async (reg) => {
        if (!reg.active) {
          const worker = reg.installing ?? reg.waiting;
          if (worker) await new Promise<void>((resolve, reject) => {
            const changed = () => {
              if (worker.state === "activated") { worker.removeEventListener("statechange", changed); resolve(); }
              else if (worker.state === "redundant") { worker.removeEventListener("statechange", changed); reject(new Error("Office could not prepare offline support.")); }
            };
            worker.addEventListener("statechange", changed);
            changed();
          });
        }
        return reg;
      })
      .catch((error) => { registration = undefined; throw error; });
  }
  return registration;
}
