// The public relay moved from Sweden to Germany (19 Dec 2026). Browsers remembered the old address and
// old invitation links carry it: currentRelay (site/js/lobby.js) must turn it into PUBLIC_RELAY and
// leave every other relay alone. No relay or browser needed:  node tests/lobby-relay.test.mjs
globalThis.window = { localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null } };
globalThis.location = { hostname: 'ralf1108.github.io', href: 'https://ralf1108.github.io/RunThemAll/' };
const { currentRelay, PUBLIC_RELAY } = await import(new URL('../site/js/lobby.js', import.meta.url).href);
let fails = 0;
const ok = (cond, what) => { console.log(cond ? 'ok  ' : 'FAIL', what); if (!cond) fails++; };
const SWEDEN = 'wss://blindswitch.calmbush-df741883.swedencentral.azurecontainerapps.io';
ok(PUBLIC_RELAY.includes('germanywestcentral'), 'the public relay is the one in Germany');
ok(currentRelay(SWEDEN) === PUBLIC_RELAY, 'the old relay in Sweden means the public relay');
ok(currentRelay(SWEDEN + '/') === PUBLIC_RELAY, '... also with a slash at the end');
ok(currentRelay(' ' + SWEDEN + ' ') === PUBLIC_RELAY, '... and with spaces around it');
ok(currentRelay('ws://localhost:8090') === 'ws://localhost:8090', 'a local relay stays');
ok(currentRelay('wss://my-relay.example') === 'wss://my-relay.example', 'another relay stays');
console.log(fails ? `${fails} failed` : 'lobby relay: all ok');
process.exit(fails ? 1 : 0);
