// A program in a hidden tab: paused when alone, running in a multiplayer room. Needs a relay (see README).
import { RUNNING, check, enterRoom, randomRoom, relayProxy, run, sleep, startDemo, tab } from './lib.mjs';

const test = (id, warmUp) => async () => {
  const other = await tab('about:blank'), t = await tab(), proxy = await relayProxy();
  await t.show();
  await startDemo(t, id);
  await t.until(RUNNING, 120000);
  await sleep(warmUp);
  const rate = async (wanted, what) => {
    const r = await t.rate();
    check(wanted ? r > 1 : r === 0, what, `${r.toFixed(1)} pictures/s`);
  };
  await rate(true, 'runs');
  await other.show();
  await rate(false, 'paused in the hidden tab');
  await t.show();
  await rate(true, 'goes on when shown');
  await t.click('btn-pause');
  await other.show();
  await t.show();
  await rate(false, 'a pause by the user stays');
  await t.click('btn-pause');
  await enterRoom(t, 'Anna', randomRoom(), proxy.url);
  await other.show();
  await rate(true, 'in a room: runs in the hidden tab');
  proxy.down = true;
  proxy.cut();
  await sleep(1000);
  await rate(true, 'connection lost: still runs while the page tries to come back');
  await t.click('np-stop');
  await sleep(500);
  await rate(false, 'stopped trying: paused in the hidden tab');
  await t.show();
  check(!t.errors().length, 'no errors in the page', t.errors().join(' | ').slice(0, 300));
  await t.close();
};

await run({
  doom: test('doom', 8000),
  skifree: test('skifree', 15000),
  nova: test('nova', 6000),
  kolibrios: test('kolibrios', 20000),
});
