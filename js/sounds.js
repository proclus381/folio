const SOUNDS = [
  {
    url: new URL('../assets/sounds/book-pages-turning.wav', import.meta.url),
    start: 0.742,
    end: 1.241,
    type: 'page-turn',
  },
  {
    url: new URL('../assets/sounds/book-pages-turning.wav', import.meta.url),
    start: 2.301,
    end: 2.816,
    type: 'page-turn',
  },
  {
    url: new URL('../assets/sounds/book-pages-turning.wav', import.meta.url),
    start: 3.150,
    end: 3.801,
    type: 'page-turn',
  },
  {
    url: new URL('../assets/sounds/book-pages-turning.wav', import.meta.url),
    start: 8.511,
    end: 9.192,
    type: 'page-turn',
  },
  {
    url: new URL('../assets/sounds/book-open.wav', import.meta.url),
    start: 0.572,
    end: 1.298,
    type: 'book-open',
  },
  {
    url: new URL('../assets/sounds/pencil-writing.wav', import.meta.url),
    start: 0.000,
    end: 34.000,
    type: 'pencil-writing',
  },
  {
    url: new URL('../assets/sounds/book-close.wav', import.meta.url),
    start: 1.068,
    end: 1.522,
    type: 'book-close',
  }
];

const IDLE_MS = 300;   // silencio del usuario antes de cortar
const FADE_IN = 0.04;  // segundos
const FADE_OUT = 0.12; // segundos

let context = null;
const files = new Map();
const buffers = new Map();
const lastSound = new Map();
const sessions = new Map(); // type -> sesión en curso
const outputs = new Map();
const volumes = { book: 1, writing: 1 };

function randomIndex(length) {
  const random = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / length) * length;
  do crypto.getRandomValues(random);
  while (random[0] >= limit);
  return random[0] % length;
}

function fileFor(sound) {
  let loading = files.get(sound.url.href);
  if (!loading) {
    loading = fetch(sound.url)
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load ${sound.url.href}: ${response.status}`);
        return response.arrayBuffer();
      });
    files.set(sound.url.href, loading);
    loading.then(
      () => {},
      () => files.delete(sound.url.href),
    );
  }
  return loading;
}

function bufferFor(sound, audio) {
  let loading = buffers.get(sound.url.href);
  if (!loading) {
    loading = fileFor(sound).then((data) => audio.decodeAudioData(data));
    buffers.set(sound.url.href, loading);
    loading.then(
      () => {},
      () => buffers.delete(sound.url.href),
    );
  }
  return loading;
}

for (const sound of new Map(SOUNDS.map((item) => [item.url.href, item])).values()) {
  fileFor(sound).catch((err) => console.warn('Could not preload audio file', err));
}

function pickSound(type) {
  const available = SOUNDS.filter((sound) => sound.type === type);
  if (!available.length) throw new Error(`No sounds available for ${type}`);
  const previous = lastSound.get(type);
  const choices = available.length > 1 ? available.filter((sound) => sound !== previous) : available;
  const sound = choices[randomIndex(choices.length)];
  lastSound.set(type, sound);
  return sound;
}

function audioContext() {
  context ||= new AudioContext();
  const resumed = context.state === 'suspended' ? context.resume() : Promise.resolve();
  return { audio: context, resumed };
}

function outputFor(type, audio) {
  const group = type === 'pencil-writing' ? 'writing' : 'book';
  let output = outputs.get(group);
  if (!output) {
    output = audio.createGain();
    output.gain.value = volumes[group];
    output.connect(audio.destination);
    outputs.set(group, output);
  }
  return output;
}

export function setSoundVolumes(next) {
  for (const group of ['book', 'writing']) {
    const volume = next[group];
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) throw new RangeError(`Invalid ${group} sound volume: ${volume}`);
  }
  for (const group of ['book', 'writing']) {
    const volume = next[group];
    volumes[group] = volume;
    const output = outputs.get(group);
    if (output) {
      const now = context.currentTime;
      output.gain.cancelScheduledValues(now);
      output.gain.setTargetAtTime(volume, now, 0.02);
    }
  }
}

function playRandom(type) {
  try {
    const sound = pickSound(type);
    const { audio, resumed } = audioContext();
    Promise.all([bufferFor(sound, audio), resumed])
      .then(([buffer]) => {
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(outputFor(type, audio));
        source.start(0, sound.start, sound.end - sound.start);
      })
      .catch((err) => console.warn(`Could not play ${type} sound`, err));
  } catch (err) {
    console.warn(`Could not play ${type} sound`, err);
  }
}

function stopSection(type) {
  const session = sessions.get(type);
  if (!session) return;
  sessions.delete(type); // si todavía está cargando, ya no va a arrancar
  clearTimeout(session.timer);

  const { source, gain } = session;
  if (!source) return;
  const now = context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0, now + FADE_OUT);
  source.stop(now + FADE_OUT);
}

function keepAlive(type, session) {
  clearTimeout(session.timer);
  session.timer = setTimeout(() => stopSection(type), IDLE_MS);
}

function playRandomSection(type) {
  // Si ya está sonando (o cargando), solo se pospone el corte
  const current = sessions.get(type);
  if (current) {
    keepAlive(type, current);
    return;
  }

  try {
    const sound = pickSound(type);
    const { audio, resumed } = audioContext();
    const session = { source: null, gain: null, timer: null };
    sessions.set(type, session);
    keepAlive(type, session);

    Promise.all([bufferFor(sound, audio), resumed])
      .then(([buffer]) => {
        // Se detuvo mientras cargaba
        if (sessions.get(type) !== session) return;

        const end = Math.min(sound.end, buffer.duration);
        const lengthMs = Math.floor((end - sound.start) * 1000);
        const offset = sound.start + randomIndex(lengthMs) / 1000;

        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.loopStart = sound.start;
        source.loopEnd = end;

        const gain = audio.createGain();
        gain.gain.setValueAtTime(0, audio.currentTime);
        gain.gain.linearRampToValueAtTime(1, audio.currentTime + FADE_IN);

        source.connect(gain).connect(outputFor(type, audio));
        source.start(0, offset); // sin duración: suena hasta el stop()

        session.source = source;
        session.gain = gain;
      })
      .catch((err) => {
        if (sessions.get(type) === session) stopSection(type);
        console.warn(`Could not play ${type} sound`, err);
      });
  } catch (err) {
    console.warn(`Could not play ${type} sound`, err);
  }
}

export const playPageTurn = () => playRandom('page-turn');
export const playBookOpen = () => playRandom('book-open');
export const playBookClose = () => playRandom('book-close');
export const pencilWriting = () => playRandomSection('pencil-writing');
export const stopPencilWriting = () => stopSection('pencil-writing');