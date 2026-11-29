/**
 * Each place's ambient sound, synthesised like the effects (synth.ts), so the app still ships
 * no audio files: the sea on the Shore, braziers in the arena, crickets and wind at the nest,
 * the Hall's still air and its drips, the harbour and a far bell at the market.
 *
 * A place's sound is a bed: a few long noise sources shaped by filters and slow oscillators,
 * plus small events (a crackle, a chirp, a drip, a bell) scheduled at random intervals so it
 * never loops audibly. Moving between places crossfades one bed into the next.
 */
import type { Audio } from './synth';

export type AmbientPlace = 'shore' | 'arena' | 'nest' | 'hall' | 'market';

export type Ambience = {
    /** The place to sound, or null for silence. Takes effect once audio exists. */
    set: (place: AmbientPlace | null) => void;
    /** Audio may exist now (a first tap creates it): start what was asked for. */
    wake: () => void;
};

/** Seconds to fade a bed in or out. */
const FADE = 1.6;

type Stop = () => void;

/** Two seconds of noise to loop: white, or brown (integrated, so it rumbles rather than hisses). */
const noise = (ctx: AudioContext, brown: boolean) => {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = brown ? (last + 0.02 * white) / 1.02 : white;
        data[i] = brown ? last * 3.5 : white;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    return source;
};

/** A slow oscillator swaying `param` by `depth` around its value, every `period` seconds. */
const sway = (ctx: AudioContext, param: AudioParam, period: number, depth: number) => {
    const lfo = ctx.createOscillator();
    const amount = ctx.createGain();
    lfo.frequency.value = 1 / period;
    amount.gain.value = depth;
    lfo.connect(amount);
    amount.connect(param);
    lfo.start();
    return lfo;
};

/** Noise through a filter, at a level, into `bus`; optionally swaying in loudness. */
const bed = (
    ctx: AudioContext,
    bus: AudioNode,
    opts: { brown?: boolean; filter: BiquadFilterType; freq: number; q?: number; level: number; swell?: number; period?: number },
): Stop => {
    const source = noise(ctx, opts.brown ?? false);
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    filter.type = opts.filter;
    filter.frequency.value = opts.freq;
    filter.Q.value = opts.q ?? 0.7;
    gain.gain.value = opts.level;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    source.start();
    const lfos = opts.swell
        ? [
              sway(ctx, gain.gain, opts.period ?? 8, opts.level * opts.swell),
              // The wash opens and closes with the swell, as a wave breaks and draws back.
              sway(ctx, filter.frequency, opts.period ?? 8, opts.freq * 0.6),
          ]
        : [];
    return () => {
        source.stop();
        lfos.forEach((lfo) => lfo.stop());
    };
};

/** Calls `fire` again and again, a random `min` to `max` milliseconds apart. */
const every = (min: number, max: number, fire: () => void): Stop => {
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
        timer = setTimeout(() => {
            fire();
            next();
        }, min + Math.random() * (max - min));
    };
    next();
    return () => clearTimeout(timer);
};

/** One short tone into `to`: a chirp, a drip, a bell. */
const ping = (ctx: AudioContext, to: AudioNode, freq: number, dur: number, vol: number, slide?: number, delay = 0) => {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(to);
    osc.start(t);
    osc.stop(t + dur + 0.05);
};

/** A burst of high noise a few milliseconds long: one crackle of a fire. */
const crackle = (ctx: AudioContext, to: AudioNode) => {
    const dur = 0.01 + Math.random() * 0.03;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = 2200 + Math.random() * 2800;
    gain.gain.value = 0.15 + Math.random() * 0.35;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(to);
    source.start();
};

/** An echo for the Hall's stone: what goes in comes back, fainter, a third of a second later. */
const echo = (ctx: AudioContext, to: AudioNode) => {
    const input = ctx.createGain();
    const delay = ctx.createDelay(1);
    const feedback = ctx.createGain();
    delay.delayTime.value = 0.34;
    feedback.gain.value = 0.38;
    input.connect(to);
    input.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(to);
    return input;
};

/** Each place's bed, started into `bus`; returns what stops it. */
const PLACES: Record<AmbientPlace, (ctx: AudioContext, bus: AudioNode) => Stop[]> = {
    // The sea at the cove's mouth: slow swells, the wash opening and closing with them.
    shore: (ctx, bus) => [
        bed(ctx, bus, { brown: true, filter: 'lowpass', freq: 520, level: 0.5, swell: 0.7, period: 7.5 }),
        bed(ctx, bus, { filter: 'highpass', freq: 5200, level: 0.012, swell: 0.8, period: 11 }),
    ],
    // Braziers: a low roar and the crackle of the wood.
    arena: (ctx, bus) => [
        bed(ctx, bus, { brown: true, filter: 'lowpass', freq: 140, level: 0.45 }),
        every(40, 420, () => crackle(ctx, bus)),
    ],
    // Night in the tree: a breeze through the leaves, and crickets answering each other.
    nest: (ctx, bus) => [
        bed(ctx, bus, { filter: 'bandpass', freq: 380, q: 0.6, level: 0.12, swell: 0.8, period: 13 }),
        every(1100, 2600, () => {
            const freq = 4200 + Math.random() * 500;
            const pulses = 3 + Math.floor(Math.random() * 2);
            for (let i = 0; i < pulses; i++) ping(ctx, bus, freq, 0.04, 0.06, undefined, i * 0.07);
        }),
    ],
    // The Hall's still air, and now and then a drip echoing off the stone.
    hall: (ctx, bus) => {
        const stone = echo(ctx, bus);
        return [
            bed(ctx, bus, { brown: true, filter: 'lowpass', freq: 180, level: 0.3 }),
            every(3000, 7000, () => ping(ctx, stone, 1300 + Math.random() * 400, 0.12, 0.09, 900)),
            () => stone.disconnect(),
        ];
    },
    // The harbour: smaller water against the quay, and a bell somewhere across it.
    market: (ctx, bus) => [
        bed(ctx, bus, { brown: true, filter: 'lowpass', freq: 420, level: 0.32, swell: 0.6, period: 9 }),
        every(8000, 15000, () => {
            ping(ctx, bus, 660, 2.4, 0.08);
            ping(ctx, bus, 1320, 1.6, 0.025);
        }),
    ],
};

/** How loud the ambience sits under the effects: present, never in the way. */
const LEVEL = 0.35;

export const createAmbience = (audio: () => Audio | null): Ambience => {
    let wanted: AmbientPlace | null = null;
    let playing: { place: AmbientPlace; bus: GainNode; stops: Stop[] } | null = null;

    const fadeOut = (ctx: AudioContext, current: NonNullable<typeof playing>) => {
        const t = ctx.currentTime;
        current.bus.gain.cancelScheduledValues(t);
        current.bus.gain.setValueAtTime(Math.max(current.bus.gain.value, 0.0001), t);
        current.bus.gain.exponentialRampToValueAtTime(0.0001, t + FADE);
        setTimeout(() => {
            current.stops.forEach((stop) => stop());
            current.bus.disconnect();
        }, FADE * 1000 + 100);
    };

    const sync = () => {
        const a = audio();
        if (!a || playing?.place === wanted) return;
        if (playing) fadeOut(a.ctx, playing);
        playing = null;
        if (!wanted) return;
        const bus = a.ctx.createGain();
        const t = a.ctx.currentTime;
        bus.gain.setValueAtTime(0.0001, t);
        bus.gain.exponentialRampToValueAtTime(LEVEL, t + FADE);
        bus.connect(a.out);
        playing = { place: wanted, bus, stops: PLACES[wanted](a.ctx, bus) };
    };

    return {
        set: (place) => {
            wanted = place;
            sync();
        },
        wake: sync,
    };
};
