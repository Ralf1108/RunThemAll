// OpenTTD (Windows 32 bit, Boxedwine with Wine 6): Anna starts a server, Ben finds it with
// "Search LAN" and joins; the map goes through the relay. Needs Boxedwine build 3 or newer.
// Notes: README.md in this folder.
import { check, click, finish, keys, players, run, sleep, traffic } from './game.mjs';

// Positions in OpenTTD's 800 x 600 window (Boxedwine's screen), from screenshots of OpenTTD 15.3.
const AT = {
  closeMessage: [268, 279], // "no compatible GPU found"
  surveyNo: [333, 348], // "Participate in automated survey?"
  closeSoundMessage: [268, 283], // "Only a fallback sound set was found"
  multiplayer: [400, 319], // main menu
  playerName: [626, 98],
  startServer: [635, 520],
  newGame: [322, 345], // in "Start new multiplayer game"
  generate: [400, 433],
  searchLan: [321, 520],
  firstServer: [167, 134],
  joinGame: [549, 499],
};

async function toMultiplayer(t, name) {
  for (const p of ['closeMessage', 'surveyNo', 'closeSoundMessage', 'multiplayer', 'playerName']) await click(t, ...AT[p]);
  await keys(t, [...name]);
}

await run({
  async 'openttd: server and client'() {
    const [a, b] = await players('openttd');
    await sleep(45000); // Wine and OpenTTD start
    await toMultiplayer(a, 'anna');
    await click(a, ...AT.startServer);
    await keys(a, [...'test']); // name of the game
    await click(a, ...AT.newGame);
    await click(a, ...AT.generate);
    await sleep(20000); // the map is made, the server runs
    await toMultiplayer(b, 'ben');
    const n = await b.ev('__packets');
    await click(b, ...AT.searchLan);
    await sleep(3000);
    check(await b.ev('__packets') > n, 'Search LAN gets an answer from the server');
    await click(b, ...AT.firstServer);
    await click(b, ...AT.joinGame);
    await sleep(30000); // the map comes over the relay (about 90 KB)
    await traffic(a, b, 'both play: the server sends its game steps, the client answers');
    await sleep(10000);
    await traffic(a, b, 'still connected 10 s later');
    await finish('openttd', a, b);
  },
});
