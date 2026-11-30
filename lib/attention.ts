"use client";

/*
 * Getting attention when the tab is in the background:
 * - the tab title flashes ("🔔 Called to cabin") while something urgent is waiting,
 *   and shows the unread count otherwise ("(3) Chat · Office");
 * - the favicon gets a badge with the unread count (or a dot for urgent alerts).
 */

const urgent = new Map<string, string>();
let unread = 0;
let base = "";
let lastSet = "";
let timer: ReturnType<typeof setInterval> | null = null;
let tick = 0;
let lastIcon = "";

function currentBase() {
  // Next.js updates document.title on navigation; pick that up as the new base.
  if (document.title !== lastSet) base = document.title.replace(/^(\(\d+\+?\)\s|🔔[^·]*·\s)/u, "");
  return base;
}

function setTitle(t: string) {
  lastSet = t;
  if (document.title !== t) document.title = t;
}

function render() {
  const b = currentBase();
  const flash = [...urgent.values()][0];
  const prefix = unread ? `(${unread > 99 ? "99+" : unread}) ` : "";
  if (flash && document.visibilityState === "hidden" && tick % 2 === 0) setTitle(`${flash} · ${b}`);
  else if (flash && document.visibilityState === "hidden") setTitle(`${prefix}${b}`);
  else setTitle(`${prefix}${b}`);
  drawFavicon(unread, !!flash);
}

function ensureLoop() {
  if (timer || typeof window === "undefined") return;
  timer = setInterval(() => {
    tick++;
    render();
  }, 1000);
  document.addEventListener("visibilitychange", render);
}

/** Something urgent (a cabin call, an update request) wants attention. null clears it. */
export function setAttention(key: string, text: string | null) {
  if (typeof window === "undefined") return;
  if (text) urgent.set(key, text);
  else urgent.delete(key);
  ensureLoop();
  render();
}

export function setUnreadCount(n: number) {
  if (typeof window === "undefined") return;
  unread = Math.max(0, n);
  ensureLoop();
  render();
}

/* ---------------- favicon badge ---------------- */

function drawFavicon(count: number, dot: boolean) {
  const key = `${count}:${dot}`;
  if (key === lastIcon) return;
  lastIcon = key;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  if (!ctx) return;
  // Base: the app mark — a dodger-blue rounded square with an open white "O" and a dot.
  const g = ctx.createLinearGradient(0, 4, 0, 60);
  g.addColorStop(0, "#1E90FF");
  g.addColorStop(1, "#1873CC");
  ctx.fillStyle = g;
  roundRect(ctx, 4, 4, 56, 56, 16);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 6.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(32, 32, 14, -Math.PI / 2, 0, true);
  ctx.stroke();
  if (!(count > 0 || dot)) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(44.5, 19.5, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (count > 0 || dot) {
    ctx.fillStyle = "#D9363E";
    ctx.beginPath();
    ctx.arc(46, 18, count > 0 ? 17 : 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    if (count > 0) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "600 22px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(count > 9 ? "9+" : String(count), 46, 19);
    }
  }
  let link = document.querySelector<HTMLLinkElement>("link[rel='icon'][data-badge]");
  if (!link) {
    // Never remove <link>s we don't own (React/Next manage <head>; removing theirs crashes
    // reconciliation with "Cannot read properties of null (reading 'removeChild')").
    // Our link goes last in <head>, which browsers prefer over earlier icon links.
    link = document.createElement("link");
    link.rel = "icon";
    link.dataset.badge = "1";
    document.head.appendChild(link);
  }
  link.type = "image/png";
  link.href = c.toDataURL("image/png");
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
