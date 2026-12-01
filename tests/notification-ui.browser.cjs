const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const { chromium } = require(process.env.OFFICE_PLAYWRIGHT_PATH || 'playwright');
const bundle = path.join(os.tmpdir(), 'office-notification-ui-check.js');
const mock = `
import React from 'react';
export const useSession = () => ({uid:'alice',role:'employee'});
export const useToast = () => (...args) => { window.__toasts = [...(window.__toasts||[]), args]; };
export const usePathname = () => '/dashboard';
export default function Link(props) { return React.createElement('a', props); }
export function isIosDevice() { return /iPhone/.test(navigator.userAgent); }
export function needsHomeScreen() { return isIosDevice(); }
export function pushEnabledHere(uid) { return localStorage.getItem('fcmTokenOwner') === uid; }
export async function enablePush(uid) {
  if (localStorage.getItem('forceError')) throw new Error('Allow notifications in your browser settings.');
  localStorage.setItem('fcmTokenOwner', uid); window.dispatchEvent(new Event('office-push-changed'));
}
export async function sendTestPush() { return 1; }
export function getFirebaseApp() { return {}; }
export async function isSupported() { return false; }
export function getMessaging() { return {}; }
export function onMessage() { return () => {}; }
export function playSound() {}
`;
(async () => {
  await esbuild.build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {NotificationEnrollment} from './components/notify/NotificationEnrollment'; createRoot(document.getElementById('root')).render(<NotificationEnrollment/>);`, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, jsx: 'automatic', outfile: bundle, define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'notification-ui-fixture', setup(build) {
      build.onResolve({ filter: /^(next\/link|next\/navigation|firebase\/messaging|@\/components\/auth\/SessionProvider|@\/components\/ui\/Toast|@\/lib\/(push|sounds|firebase\/client))$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: mock, loader: 'js', resolveDir: process.cwd() }));
    } }],
  });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.OFFICE_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route('http://office.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="root"></div></body></html>' }));
  const page = await context.newPage();
  const mount = async () => {
    await page.goto('http://office.test/dashboard');
    const cssDir = path.join(process.cwd(), '.next/static/css');
    if (fs.existsSync(cssDir)) for (const file of fs.readdirSync(cssDir).filter(file => file.endsWith('.css'))) await page.addStyleTag({ content: fs.readFileSync(path.join(cssDir, file), 'utf8') });
    await page.addScriptTag({ path: bundle });
  };
  try {
    await mount();
    await page.waitForFunction(() => document.querySelector('dialog')?.open);
    assert.equal(await page.locator('dialog').evaluate(el => Math.round(el.getBoundingClientRect().width)), 390);
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.waitForFunction(() => !document.querySelector('dialog').open);
    await mount();
    assert.equal(await page.locator('dialog').evaluate(el => el.open), false);
    assert.equal(await page.locator('aside').count(), 0);
    await page.evaluate(() => localStorage.setItem('office-notifications-seen:alice:dismissed', 'yesterday'));
    await mount();
    await page.getByRole('complementary', { name: 'Enable notifications' }).waitFor();
    await page.screenshot({ path: 'docs/notification-daily-banner.png' });
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('forceError','1'); });
    await mount();
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').innerText(), /Allow notifications/);
    assert.equal(await page.locator('dialog').evaluate(el => el.open), true);
    await page.evaluate(() => localStorage.removeItem('forceError'));
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('dialog').open);
    const toasts = await page.evaluate(() => window.__toasts);
    assert.ok(toasts.some(args => args[0].includes('Notifications are on')));
    const ios = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1' });
    await ios.route('http://office.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="root"></div></body></html>' }));
    const iphone = await ios.newPage();
    await iphone.goto('http://office.test/dashboard');
    await iphone.addScriptTag({ path: bundle });
    await iphone.getByText(/Add Office to your Home Screen/).waitFor();
    const result = { scenario: 'Actual NotificationEnrollment at 390x844, isolated session/push API fixture', firstLoginFullScreen: true, skipPersistsToday: true, reminderReturnsNextDay: true, errorKeepsDialogOpen: true, retryEnablesAndConfirms: true, iosHomeScreenInstructions: true, limitation: 'Permission registration and FCM are fixture calls here; actual client lifecycle covered by push-client tests. No live delivery or authenticated app session claimed.' };
    fs.writeFileSync('docs/notification-ui-check.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    await ios.close();
  } finally { await browser.close(); fs.rmSync(bundle, { force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
