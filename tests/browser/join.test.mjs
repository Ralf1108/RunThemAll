// A member of the room starts a program: the others are asked whether they join, but only for games
// for several players (demos.json: multiplayer). Needs a relay (see README).
import { DIALOG, RELAY, RUNNING, SITE, check, enterRoom, pressDialog, randomRoom, run, sleep, startDemo, tab } from './lib.mjs';

const pair = async () => {
  const room = randomRoom(), a = await tab(), b = await tab();
  await enterRoom(a, 'Anna', room);
  await enterRoom(b, 'Ben', room);
  await a.until(`document.querySelectorAll('#np-members li').length === 2`);
  return [a, b];
};
const finish = async (...tabs) => {
  for (const t of tabs) {
    check(!t.errors().length, 'no errors in the page', t.errors().join(' | ').slice(0, 300));
    await t.close();
  }
};
const joinInList = `[...document.querySelectorAll('#np-members button')].find((x) => x.textContent === 'Join').click()`;
const title = (t) => t.text('run-title');

await run({
  async 'the host starts Doom, the guest joins'() {
    const [a, b] = await pair();
    await a.show();
    await startDemo(a, 'doom');
    check((await b.until(DIALOG)).startsWith('Join Doom'), 'the guest is asked');
    await b.show();
    await b.ev(pressDialog('Join'));
    await b.until(RUNNING);
    check((await title(b)) === (await title(a)), 'both run the same', await title(b));
    await finish(a, b);
  },
  async 'the guest starts Doom, the host joins: a round for both'() {
    const [a, b] = await pair();
    await startDemo(b, 'doom');
    await a.until(DIALOG);
    await a.show();
    await a.ev(pressDialog('Join'));
    await sleep(3000);
    await a.until(RUNNING);
    await b.until(RUNNING);
    check((await title(b)) === (await title(a)), 'both run the same', await title(b));
    await finish(a, b);
  },
  async 'own file: only told what was started'() {
    const [a, b] = await pair();
    await a.ev(`(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([0xeb, 0xfe])], 'MYGAME.COM'));
      const i = document.getElementById('input-files'); i.files = d.files; i.dispatchEvent(new Event('change')); })()`);
    await a.until(`!document.getElementById('choose').hidden`);
    await a.click('btn-start');
    await b.until(DIALOG);
    check((await b.text('msg-text')).startsWith('MYGAME.COM'), 'name of the program');
    check((await b.ev(`document.querySelectorAll('#msg-actions button').length`)) === 1, 'no Join button');
    await finish(a, b);
  },
  async 'a demo for one player: no question, no Join, no demo in the invitation'() {
    const [a, b] = await pair();
    await a.show();
    await startDemo(a, 'nova');
    await a.until(RUNNING);
    await sleep(4000);
    check(await b.ev(DIALOG) === '', 'not asked');
    check(!(await b.ev(`[...document.querySelectorAll('#np-members button')].some((x) => x.textContent === 'Join')`)), 'no Join in the list');
    check(await b.ev(`document.getElementById('run-message').textContent`) === '', 'no line either');
    const link = await a.ev(`import('./js/lobby.js').then((m) => m.inviteLink())`);
    check(!new URL(link).searchParams.has('demo'), 'the invitation has no demo', link);
    await finish(a, b);
  },
  async 'Not now, no second question after a reload, Join in the list'() {
    const [a, b] = await pair();
    await startDemo(a, 'doom');
    await b.until(DIALOG);
    await b.ev(pressDialog('Not now'));
    await b.cmd('Page.reload');
    await sleep(1500);
    await b.until(`!document.getElementById('np-room').hidden`);
    await sleep(4000);
    check(await b.ev(DIALOG) === '', 'not asked again');
    await b.show();
    await b.ev(joinInList);
    await b.until(RUNNING);
    check((await title(b)) === (await title(a)), 'plays with the other one', await title(b));
    await finish(a, b);
  },
  async 'another program runs: a line, no dialog'() {
    const [a, b] = await pair();
    await startDemo(b, 'heretic');
    await a.until(DIALOG);
    await a.ev(pressDialog('Not now'));
    await startDemo(a, 'doom');
    await b.until(`document.getElementById('run-message').textContent.includes('started Doom')`);
    check(await b.ev(DIALOG) === '', 'no dialog');
    await b.click('btn-multiplayer');
    await b.ev(joinInList);
    check((await b.ev(DIALOG)).startsWith('Join Doom'), 'Join in the list asks before it stops the program');
    await finish(a, b);
  },
  async 'an invitation link does not ask'() {
    const room = randomRoom(), a = await tab();
    await enterRoom(a, 'Anna', room);
    await startDemo(a, 'doom');
    await a.until(RUNNING);
    const b = await tab(`${SITE}?${new URLSearchParams({ room, relay: RELAY, demo: 'doom' })}#pw=a-test-password-77`);
    let asked = '';
    for (let i = 0; i < 30; i++) { asked ||= await b.ev(DIALOG); await sleep(250); }
    await b.until(RUNNING);
    check(asked === '', 'the demo of the link just starts', asked);
    await finish(a, b);
  },
});
