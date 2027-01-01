// The link between the phones. Messages go through free public MQTT relays, which need
// no account. Everything is encrypted with a key made from the game code, and the topic
// name is derived from the code too, so the relays only see scrambled data.
// All relays are used at once: the game works as long as one of them is up.

const DEFAULT_RELAYS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const BEAT_MS = 10_000;
const AWAY_MS = 25_000;

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1
export const CODE_LENGTH = 6;

export function newCode() {
  let out = '';
  while (out.length < CODE_LENGTH) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b < 248) out += ALPHABET[b % 31];
  }
  return out;
}

export function cleanCode(text) {
  return [...text.toUpperCase()].filter((c) => ALPHABET.includes(c)).join('').slice(0, CODE_LENGTH);
}

export async function deriveRoom(code) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('two-phone-yahtzee/1'), iterations: 200_000 }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const topic = 'yz2/' + [...bits.slice(32)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { key, topic };
}

export async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))));
  const out = new Uint8Array(12 + body.length);
  out.set(iv);
  out.set(body, 12);
  return out;
}

export async function unseal(key, bytes) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

/**
 * Opens the link for one game.
 * getState() returns this phone's side; onSide(side) gets the other phone's;
 * onLink({online, here}) tells whether we are connected and the given opponent is present.
 */
export function openLink(code, { getState, onSide, onLink, relays = window.YZ_RELAYS ?? DEFAULT_RELAYS }) {
  let closed = false;
  let room = null;
  let clients = [];
  const seenAt = new Map();

  const online = () => clients.some((c) => c.connected);
  const report = () => {
    if (!closed) onLink({ online: online(), here: (id) => Date.now() - (seenAt.get(id) ?? 0) < AWAY_MS });
  };

  async function send(targets = clients) {
    if (!room || closed) return;
    const side = getState();
    const payload = await seal(room.key, side);
    for (const c of targets) {
      if (c.connected) c.publish(`${room.topic}/${side.role}/${side.id}`, payload, { qos: 1, retain: true });
    }
  }

  async function take(payload, live) {
    let side;
    try { side = await unseal(room.key, new Uint8Array(payload)); } catch { return; } // not ours
    if (closed || !side || side.id === getState().id) return;
    if (live) seenAt.set(side.id, Date.now());
    onSide(side);
    report();
  }

  const beat = setInterval(() => {
    if (document.visibilityState === 'visible') send();
    report();
  }, BEAT_MS);

  function connect() {
    for (const c of clients) c.end(true);
    clients = relays.map((url) => {
      const c = window.mqtt.connect(url, {
        clientId: 'yz' + crypto.randomUUID().replaceAll('-', '').slice(0, 20),
        clean: true, keepalive: 30, connectTimeout: 10_000, reconnectPeriod: 3000, queueQoSZero: false,
      });
      c.on('connect', () => {
        c.subscribe(`${room.topic}/#`, { qos: 1 }, () => send([c]));
        report();
      });
      c.on('message', (_t, payload, packet) => take(payload, !packet.retain));
      c.on('close', report);
      c.on('error', () => {}); // it retries by itself; the screen shows when no relay is up
      return c;
    });
  }

  // iPhones freeze the connection of a page in the background. Start afresh on return.
  let waking = 0;
  const wake = () => {
    if (document.visibilityState !== 'visible' || !room) return;
    clearTimeout(waking);
    waking = setTimeout(() => { if (!closed) connect(); }, 100);
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);

  const ready = deriveRoom(code).then((r) => {
    if (closed) return;
    room = r;
    connect();
  });

  return {
    send: () => send(),
    async close() {
      await ready;
      closed = true;
      clearInterval(beat);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      for (const c of clients) c.end(false);
    },
  };
}
