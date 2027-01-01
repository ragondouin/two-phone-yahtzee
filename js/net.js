// The link between the phones. Messages go through free public MQTT relays, which need
// no account. Everything is encrypted with a key made from the player codes, and the topic
// name is derived from them too, so the relays only see scrambled data.
// Change RULES when phones on the old and new version could no longer play each other.
// For a change in scoring alone, raise EDITION in rules.js instead.
// All relays are used at once: the game works as long as one of them is up.

const RULES = 'two-phone-yatzy/2';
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

export async function deriveRoom(secret) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(RULES), iterations: 200_000 }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const topic = 'yz3/' + [...bits.slice(32)].map((b) => b.toString(16).padStart(2, '0')).join('');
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
 * Joins a room on every relay. onConnect(publishHere) runs for each relay that comes up,
 * onMessage(value, live) for each message (live is false for one kept from earlier),
 * onChange() when the connection comes or goes.
 */
function openRoom(secret, { onConnect, onMessage, onChange }) {
  const relays = window.YZ_RELAYS ?? DEFAULT_RELAYS;
  let closed = false;
  let room = null;
  let clients = [];

  async function publish(name, value, targets = clients) {
    if (!room || closed) return;
    const payload = await seal(room.key, value);
    for (const c of targets) {
      if (c.connected) c.publish(`${room.topic}/${name}`, payload, { qos: 1, retain: true });
    }
  }

  async function take(payload, live) {
    let value;
    try { value = await unseal(room.key, new Uint8Array(payload)); } catch { return; } // not ours
    if (!closed && value) onMessage(value, live);
  }

  const changed = () => { if (!closed) onChange?.(); };

  function connect() {
    for (const c of clients) c.end(true);
    clients = relays.map((url) => {
      const c = window.mqtt.connect(url, {
        clientId: 'yz' + crypto.randomUUID().replaceAll('-', '').slice(0, 20),
        clean: true, keepalive: 10, connectTimeout: 10_000, reconnectPeriod: 3000, queueQoSZero: false,
      });
      c.on('connect', () => {
        c.subscribe(`${room.topic}/#`, { qos: 1 }, () => onConnect?.((name, value) => publish(name, value, [c])));
        changed();
      });
      c.on('message', (_t, payload, packet) => take(payload, !packet.retain));
      c.on('close', changed);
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

  const ready = deriveRoom(secret).then((r) => {
    if (closed) return;
    room = r;
    connect();
  });

  return {
    publish,
    online: () => clients.some((c) => c.connected),
    async close() {
      closed = true;
      await ready;
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      for (const c of clients) c.end(false);
    },
  };
}

const inboxOf = (code) => `inbox ${code}`;

/** Listens for players who entered this player's code. */
export function openInbox(code, onInvite) {
  return openRoom(inboxOf(code), {
    onMessage(v) {
      if (typeof v.from === 'string' && v.from.length === CODE_LENGTH && cleanCode(v.from) === v.from && v.from !== code
        && typeof v.name === 'string' && v.name.length <= 20 && Number.isInteger(v.at)) onInvite(v);
    },
  });
}

/** Tells another player that `invite.from` wants to play. Stays open so a slow relay still gets it. */
export function sendInvite(to, invite) {
  return openRoom(inboxOf(to), { onConnect: (publish) => publish(invite.from, invite), onMessage() {} });
}

/**
 * Opens the link for the game between two player codes.
 * getState() returns this phone's side; onSide(side) gets the other phone's;
 * onLink({online, here}) tells whether we are connected and the opponent is present.
 */
export function openLink(codes, { getState, onSide, onLink }) {
  let seenAt = 0;
  const report = () => onLink({ online: room.online(), here: Date.now() - seenAt < AWAY_MS });
  const room = openRoom(`game ${[...codes].sort().join(' ')}`, {
    onConnect: (publish) => publish(getState().id, getState()),
    onMessage(side, live) {
      if (side.id === getState().id) return;
      if (live) seenAt = Date.now();
      onSide(side);
      report();
    },
    onChange: report,
  });
  const send = () => room.publish(getState().id, getState());
  const beat = setInterval(() => {
    if (document.visibilityState === 'visible') send();
    report();
  }, BEAT_MS);
  return { send, close() { clearInterval(beat); return room.close(); } };
}
