import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getPetAvatar, hasKnownSpecies, petArtUrl, petVisualTraits, type Pet } from '@shared/core';

import { FOOTLINE, poseSheetFor, type Pose, type PoseSheet } from '@components/game/pose-sheets';
import styles from './pet-art.module.css';

/**
 * A pet's picture: its species' pose sheet when its species has one (docs/plan-sky-islands.md,
 * Preset pets), in the pose asked for, and otherwise its generated art, falling back to its
 * emoji avatar.
 *
 * Progressive enhancement on purpose. The emoji is what shipped and what every
 * pet has; the image is an improvement layered on top when three things hold:
 * `VITE_IMAGE_SERVICE_URL` is configured, the pet has an identifier the service
 * can resolve, and the image actually loads. Any of those failing leaves the UI
 * exactly as it was rather than showing a broken frame.
 *
 * While art is *on its way*, a spinner holds the space rather than the emoji. The
 * two cases look the same to a viewer but are not: an emoji is a final answer for
 * a pet with no art, whereas a pet whose first-ever request is still generating —
 * which takes seconds — has art coming. Showing the emoji there presented a
 * placeholder as the finished thing and then swapped it out under the reader.
 * The emoji still covers every case where nothing is coming: no service
 * configured, no identifier to resolve, or the image gave up after its retry.
 *
 * Sizing is inherited, not declared: the image is 1em square, so it matches
 * whatever font-size the surrounding avatar style already sets, and no CSS
 * changes anywhere.
 */

/**
 * How long to wait before the single retry, matching the `Retry-After: 30` the
 * service sends when a pet's art is still generating.
 *
 * An <img> reports only that it failed, never why, so a 503 that means "come back
 * shortly" is indistinguishable from a 404 that never will be. One retry is the
 * cheap way to cover the first: without it the very first viewer of a cold pet
 * sees the emoji until they reload the page, even though the art finished
 * seconds later. One is also the limit: a gallery of genuinely broken images
 * should not retry forever.
 */
const RETRY_AFTER_MS = 30_000;

/** A pet's species and its pose sheet, or null when its species has none yet or its DNA cannot be
 *  read (a pet handed over with no DNA keeps its painting rather than breaking the picture). */
/** The chain is read when present: a 3.0 (EVM) pet's species id names its animal (`petVisualTraits`). */
type SpeciesPet = Pick<Pet, 'dna' | 'speciesId'> & { chain?: Pet['chain'] };

const speciesSheetOf = (pet: SpeciesPet) => {
    try {
        // A 3.0 EVM pet without its species id is never drawn by the DNA rule, which would show a
        // different animal: it keeps the art service's picture of that very pet, or its emoji.
        if (!hasKnownSpecies(pet)) return null;
        return poseSheetFor(petVisualTraits({ dna: BigInt(pet.dna), rarity: 1, speciesId: pet.speciesId, chain: pet.chain }));
    } catch {
        return null;
    }
};

const sheetOf = (pet: SpeciesPet): PoseSheet | null => speciesSheetOf(pet)?.sheet ?? null;

/** The name of a pet's species when it has a pose sheet (`fox`, `komodo-dragon`), or null. */
export const petSpecies = (pet: SpeciesPet): string | null => speciesSheetOf(pet)?.species ?? null;

/**
 * The route shape lives in `@shared/core` so the mobile app addresses pets the
 * same way; only the environment read is web-specific.
 */
export const petImageUrl = (pet: Pick<Pet, 'id' | 'chain' | 'assetKey'>): string | null =>
    // Read here rather than at module scope. Vite substitutes import.meta.env at
    // build time either way, so this costs nothing, and it means a test can stub
    // the variable without re-importing the module: doing that per test forced
    // vi.resetModules() and a dynamic import, which under a full parallel run was
    // slow enough to hit the default timeout and fail at random.
    petArtUrl(pet, import.meta.env.VITE_IMAGE_SERVICE_URL);

/** The picture a pet is drawn from away from the page (the battle stage's token and the painting
 *  a rig falls back on): its species' idle pose when its species has a sheet, which ships with the
 *  game and is there at once, or else its painting, which the art service may still be making. */
export const petPictureUrl = (pet: Pick<Pet, 'id' | 'chain' | 'assetKey' | 'dna' | 'speciesId'>): string | null =>
    sheetOf(pet)?.poses.idle ?? petImageUrl(pet);

/** What a pet's picture needs to know about it: who it is, and its DNA for its species. */
export type ArtPet = Pick<Pet, 'id' | 'chain' | 'assetKey' | 'dna' | 'name' | 'speciesId'>;

type PetArtProps = {
    pet: ArtPet;
    /**
     * The mood to show it in, when its species has a pose sheet: idle, unless the place it stands
     * says otherwise (asleep on the islands during its cooldown, cheering after a win). A pet
     * still drawn from its painting has only the one picture.
     */
    pose?: Pose;
    /**
     * Cover the nearest positioned ancestor instead of sizing to 1em.
     *
     * Only the image breaks out; the emoji stays inline and keeps whatever
     * font-size and animation the caller already gave it. That split is the
     * point: a card wants art bleeding to its edges, but an emoji stretched
     * to the same box would just be a huge glyph on a large empty field.
     *
     * The frame is the nearest ancestor that establishes a containing block, so
     * with `fill` the caller must put any `filter`, `transform` or animated
     * transform on the emoji (see `emojiClassName`) rather than on a wrapper
     * around this component. All three make an element a containing block for
     * absolutely positioned descendants, which silently traps the image at the
     * wrapper's size instead of the frame's.
     */
    fill?: boolean;
    /**
     * Applied to the emoji fallback only, so decoration meant for the glyph
     * (size, glow, float) does not land on the art. See `fill`.
     */
    emojiClassName?: string;
    /**
     * Turns the painting round to face right. Pets are painted facing left, which suits a pet
     * on the right of a battle; the one on the left is turned to face it, as the battle stage
     * draws it, so a pet faces its rival from the first frame rather than once the stage has
     * loaded. The emoji fallback stays as it is, as it does on the stage.
     */
    mirror?: boolean;
    /**
     * For a pet that goes about changing its mood (the islands'): its other moods are decoded
     * ahead, so turning to face the viewer, dozing off or cheering never waits on a picture.
     */
    warm?: boolean;
    /**
     * Draws the whole frame rather than zooming in on the animal: for a pet standing in a scene,
     * on a pedestal or the ground, rather than one filling a portrait's window. A pose sheet's
     * picture is moved so its feet land on `FOOTLINE`, the same line for every species.
     */
    whole?: boolean;
    /**
     * With `whole`, false keeps the frame centred rather than standing the feet on the footline:
     * for a whole picture in a window with no ground under it, such as the summon dialog's round
     * portal, where the footline put a species with high feet down in the curve, clipped.
     */
    grounded?: boolean;
};

/** The moods a pet about the islands changes to besides its idle one, decoded ahead so changing
 *  to one is instant; each picture once. */
const STOPS: readonly Pose[] = ['front', 'sleep', 'love', 'victory'];
const warmed = new Set<string>();
const warm = (sheet: PoseSheet) => {
    for (const pose of STOPS) {
        const url = sheet.poses[pose];
        if (warmed.has(url)) continue;
        warmed.add(url);
        const img = new Image();
        img.src = url;
        void img.decode?.().catch(() => undefined);
    }
};

const PetArt: React.FC<PetArtProps> = ({ pet, fill = false, emojiClassName, mirror = false, pose = 'idle', warm: warmAhead = false, whole = false, grounded = true }) => {
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    const sheet = useMemo(() => sheetOf({ dna: pet.dna, speciesId: pet.speciesId, chain: pet.chain }), [pet.dna, pet.speciesId, pet.chain]);
    useEffect(() => {
        if (sheet && warmAhead) warm(sheet);
    }, [sheet, warmAhead]);
    const url = sheet ? sheet.poses[pose] : petImageUrl(pet);

    // Which picture this is, apart from its pose: another pet swapped into the same place (a stage
    // whose pet is changed) starts over, rather than carrying over that the last one failed, which
    // left every later pet on its emoji, or that it loaded, which showed the new one half drawn.
    // A change of pose keeps its state: a pose sheet's pictures ship with the game and are warmed.
    const picture = `${pet.chain}:${pet.id}:${sheet ? sheet.poses.idle : (url ?? '')}`;
    const [shownFor, setShownFor] = useState(picture);
    if (shownFor !== picture) {
        setShownFor(picture);
        setFailed(false);
        setLoaded(false);
        setAttempt(0);
    }

    // Cleared when the picture changes and on unmount, so a retry meant for the last pet never
    // fires for this one, a gallery that scrolls away does not leave timers behind, and React
    // never sets state on an unmounted component.
    useEffect(() => () => clearTimeout(timer.current), [picture]);
    const emoji = getPetAvatar(pet.dna);
    // A sheet's frame leaves room round the animal for its other poses, so a portrait zooms in on
    // it about its own middle. `scale` and `transform-origin` rather than `transform`, which stays
    // free for the mirror here and for a caller's own (the islands turn a pet with it).
    // Whole, its feet are moved onto the footline every scene places its ground from: where they
    // fall in the frame differs by species, and a manta ray's stood a quarter of the frame above
    // its pedestal. `translate` rather than `transform`, for the same reason.
    const focus: React.CSSProperties = !sheet
        ? {}
        : whole
          ? grounded
              ? { translate: `0 ${((FOOTLINE - sheet.foot) * 100).toFixed(1)}%` }
              : {}
          : { scale: String(sheet.portrait.zoom), transformOrigin: `${sheet.portrait.x * 100}% ${sheet.portrait.y * 100}%` };

    const onError = () => {
        if (attempt > 0) {
            setFailed(true);
            return;
        }
        timer.current = setTimeout(() => setAttempt(1), RETRY_AFTER_MS);
    };

    // Bare text when the caller has no class for it, so the many callers that
    // style an ancestor instead keep exactly the DOM they had.
    const emojiNode = emojiClassName ? <span className={emojiClassName}>{emoji}</span> : emoji;

    if (!url || failed) return <>{emojiNode}</>;

    // The picture's box, with the mirror and the portrait's zoom.
    const placed: React.CSSProperties = fill
        ? {
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              // cover, not contain: the art is square and the frame is wider than it is tall, so
              // contain would letterbox it down to the frame's height and end up barely larger
              // than the emoji it replaced.
              objectFit: 'cover',
              transform: mirror ? 'scaleX(-1)' : undefined,
              ...focus,
          }
        : {
              gridArea: '1 / 1',
              width: '1em',
              height: '1em',
              objectFit: 'contain',
              transform: mirror ? 'scaleX(-1)' : undefined,
              ...focus,
          };

    // Deliberately not given `emojiClassName`: that class carries glyph decoration
    // (size, glow, float) meant for text, and a spinner wearing it reads as a bug.
    const pending = (
        <span style={{ gridArea: '1 / 1' }} aria-hidden>
            <span className={styles.spinner} />
        </span>
    );

    // The placeholder and the image share one grid cell, so they stack without a
    // wrapper that reserves its own space, and swapping them causes no layout
    // shift. The image is hidden with opacity rather than `display: none`
    // specifically because it must keep a layout box: `loading="lazy"` defers
    // until the element nears the viewport, and an element with no box has
    // nothing to intersect, so hiding it that way risks never loading it at all.
    return (
        <span style={{ display: 'grid', placeItems: 'center', lineHeight: 1 }}>
            {loaded ? null : pending}
            <img
                // Remounts for the retry: reusing the element with an unchanged
                // src would not refetch. The 503 is sent no-store, so the browser
                // has nothing cached to serve instead.
                key={attempt}
                src={url}
                alt={pet.name}
                // A gallery mounts every card at once, and on a cold cache each
                // miss is a generation queued behind the service's concurrency
                // limit. Lazy loading means only pets actually on screen ask for
                // art, which is the difference between a handful of requests and
                // one per pet in the collection.
                loading="lazy"
                decoding="async"
                onLoad={() => setLoaded(true)}
                onError={onError}
                style={{ ...placed, opacity: loaded ? 1 : 0 }}
            />
        </span>
    );
};

export default PetArt;
