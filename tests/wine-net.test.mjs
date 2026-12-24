// The virtual LAN of Windows programs (site/js/wine-net.js) without browser, relay or Boxedwine: two
// players on a made-up room, sockets called like Boxedwine calls them.  node tests/wine-net.test.mjs
import { WineNet, ipv4FromString } from '../site/js/wine-net.js';

let fails = 0;
const ok = (cond, what) => { console.log(cond ? 'ok  ' : 'FAIL', what); if (!cond) fails++; };
/** Until no packet is on its way any more (not a fixed time: a busy computer would fail the test). */
let flying = 0;
const tick = () => new Promise((r) => setTimeout(r, 1));
const settle = async () => { for (let quiet = 0; quiet < 3; quiet = flying ? 0 : quiet + 1) await tick(); };

// What boxedwine.js provides: socket handles, events and the memory of the guest.
let handles = 0;
globalThis.BoxedWineNetwork = { allocateSocket: () => ++handles, setEvents() {} };
globalThis.HEAPU8 = new Uint8Array(1 << 20);

/** Two clients that hand their packets to each other, in order. */
const members = [{ peer: 1, home: 1, num: 1, name: 'Anna' }, { peer: 2, home: 2, num: 2, name: 'Ben' }];
class FakeClient extends EventTarget {
  constructor(me) { super(); Object.assign(this, { peer: me, home: me, num: me, members }); }
  homeOf(peer) { return peer; }
  peerOf(home) { return home; }
  sendPacket(to, data) {
    const copy = data.slice();
    flying++;
    setTimeout(() => {
      flying--;
      this.other.dispatchEvent(new CustomEvent('packet', { detail: { from: this.peer, data: copy } }));
    }, 1);
  }
}
const a = new FakeClient(1), b = new FakeClient(2);
a.other = b;
b.other = a;
const anna = new WineNet(a), ben = new WineNet(b);

const TCP = 1, UDP = 2;
const write = (net, s, text) => {
  const bytes = new TextEncoder().encode(text);
  HEAPU8.set(bytes, 0);
  return net.send(s, 0, bytes.length, 0, 0, 0);
};
const read = (net, s) => {
  const n = net.recv(s, 4096, 4096, 0);
  return n < 0 ? n : new TextDecoder().decode(HEAPU8.slice(4096, 4096 + n));
};

const server = ben.socket(2, TCP);
ben.bind(server, 0, 5000);
ben.listen(server);
async function connected() {
  const s = anna.socket(2, TCP);
  anna.connect(s, ipv4FromString('192.168.78.2'), 5000);
  await settle();
  return [s, ben.accept(server)];
}

{
  const [s, t] = await connected();
  write(anna, s, 'hello');
  await settle();
  ok(read(ben, t) === 'hello', 'TCP: data arrives');
  write(ben, t, 'back');
  await settle();
  ok(read(anna, s) === 'back', 'TCP: ... and the answer');
}
{
  const [s, t] = await connected();
  write(anna, s, 'last words');
  anna.close(s); // at once, in the same task
  await settle();
  ok(read(ben, t) === 'last words', 'TCP: data written right before close() arrives');
  ok(read(ben, t) === '', '... then the end of the stream');
}
{
  const [s, t] = await connected();
  write(anna, s, 'done');
  anna.shutdown(s, 1);
  await settle();
  ok(read(ben, t) === 'done', 'TCP: data written right before shutdown() arrives');
  ok(anna.getError(s) === 0, '... and the connection is not reset');
}
{
  const s = anna.socket(2, UDP), t = ben.socket(2, UDP);
  ben.bind(t, 0, 6000);
  HEAPU8.set([1, 2, 3], 0);
  anna.send(s, 0, 3, 0, ipv4FromString('255.255.255.255'), 6000);
  await settle();
  ok(ben.recv(t, 4096, 100, 0) === 3, 'UDP: a broadcast arrives');
}
console.log(fails ? `${fails} failed` : 'wine-net: all ok');
process.exit(fails ? 1 : 0);
