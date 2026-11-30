const root = 'C:/nvm4w/nodejs/node_modules/firebase-tools/lib/';
(async () => {
 const auth = require(root + 'auth.js');
 const options = { project: 'office-tracker-76fa8', ...auth.getGlobalDefaultAccount() };
 await require(root + 'requireAuth.js').requireAuth(options);
 const {Client} = require(root + 'apiv2.js');
 const client = new Client({urlPrefix:'https://firestore.googleapis.com', apiVersion:'v1'});
 const result = await client.get('/projects/' + options.project + '/databases/(default)/collectionGroups/-/indexes');
 console.log(JSON.stringify(result.body.indexes.map(i => ({collection: i.name.split('/collectionGroups/')[1].split('/')[0], state:i.state, fields:i.fields.filter(f => f.fieldPath !== '__name__').map(f=>f.fieldPath)})), null, 2));
})().catch(e => {console.error(e.message);process.exitCode=1;});
