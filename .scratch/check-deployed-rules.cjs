const fs = require('node:fs');
const root = 'C:/nvm4w/nodejs/node_modules/firebase-tools/lib/';
(async () => {
 const auth = require(root + 'auth.js');
 const options = { project: 'office-tracker-76fa8', ...auth.getGlobalDefaultAccount() };
 await require(root + 'requireAuth.js').requireAuth(options);
 const rules = require(root + 'gcp/rules.js');
 const releases = await rules.listAllReleases(options.project);
 const release = releases.find(r => /\/releases\/cloud\.firestore(?:\/\(default\))?$/.test(r.name));
 if (!release) throw new Error('No active Firestore rules release');
 const files = await rules.getRulesetContent(release.rulesetName);
 const local = fs.readFileSync('firestore.rules', 'utf8').replace(/\r\n/g, '\n');
 console.log(JSON.stringify({release, files: files.map(f => ({name: f.name, matchesLocal: f.content.replace(/\r\n/g, '\n') === local, hasProjectSummaries: f.content.includes('match /projectSummaries/'), hasProjectSettings: f.content.includes('match /settings/projects')}))}, null, 2));
})().catch(e => { console.error(e.message); process.exitCode = 1; });
