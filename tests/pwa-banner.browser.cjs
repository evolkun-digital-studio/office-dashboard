const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const { chromium } = require(process.env.OFFICE_PLAYWRIGHT_PATH || 'playwright');
const bundle = path.join(os.tmpdir(), 'office-pwa-banner-check.js');

(async () => {
  await esbuild.build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client';
      import {PwaProvider,useOfficeInstall} from './components/pwa/PwaProvider';
      function Menu(){const {available,install}=useOfficeInstall();return <button id="explicit-install" disabled={!available} onClick={install}>Install from account menu</button>}
      createRoot(document.getElementById('root')).render(<PwaProvider><Menu/></PwaProvider>);`,
      resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, jsx: 'automatic', outfile: bundle,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'worker-fixture', setup(build) {
      build.onResolve({ filter: /^@\/lib\/service-worker$/ }, () => ({ path: 'worker', namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        contents: 'export const registerOfficeWorker=()=>{window.fixtureReady=true;return Promise.resolve({active:{postMessage(){}}})};', loader: 'js',
      }));
    } }],
  });
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.OFFICE_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('http://office.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }));
    await page.goto('http://office.test');
    await page.addScriptTag({ path: bundle });
    await page.waitForFunction(() => window.fixtureReady);
    const offer = () => page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => { window.promptCalls = (window.promptCalls || 0) + 1; };
      event.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(event);
    });
    await offer();
    await page.waitForFunction(() => !document.getElementById('explicit-install').disabled);
    assert.equal(await page.locator('[aria-label="Install Office"]').count(), 0, 'optional banner must not delay initial content');
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown')));
    await page.waitForFunction(() => !!document.querySelector('[aria-label="Install Office"]'));
    await page.getByRole('button', { name: 'Dismiss install banner' }).click();
    assert.equal(await page.locator('[aria-label="Install Office"]').count(), 0);
    assert.equal(await page.locator('#explicit-install').isEnabled(), true, 'dismissal preserves explicit install');
    await page.locator('#explicit-install').click();
    await page.waitForFunction(() => window.promptCalls === 1);
    const result = { scenario: 'Actual PwaProvider, controlled install event, mobile viewport',
      bannerAbsentBeforeInteraction: true, installMenuAvailableImmediately: true,
      bannerShownAfterInteraction: true, dismissalPreservesInstall: true, explicitInstallPrompts: 1 };
    fs.writeFileSync('docs/performance-install-banner-check.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally {
    await browser.close();
    fs.rmSync(bundle, { force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
