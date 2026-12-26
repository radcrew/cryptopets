import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import type { Pet } from '@shared/core';
import PetArt, { petSpecies } from '@components/pet/pet-art';

// Most of these tests are about the art service, which draws a species without a pose sheet. Which
// species have one grows batch by batch, so the sheets are switched off here unless a test asks
// for them, rather than the sample pet having to be an animal nobody has drawn yet.
const sheets = vi.hoisted(() => ({ on: false }));
vi.mock('@components/game/pose-sheets', async (importOriginal) => {
    const real = await importOriginal<typeof import('@components/game/pose-sheets')>();
    return { ...real, poseSheetFor: (...args: Parameters<typeof real.poseSheetFor>) => (sheets.on ? real.poseSheetFor(...args) : null) };
});

const SERVICE = 'https://art.example.com';

const pet = (overrides: Partial<Pet> = {}): Pet => ({
    id: '7',
    chain: 'evm',
    name: 'Sparky',
    dna: 79_34_05_61_88_13_42_07n,
    level: 1,
    rarity: 3,
    winCount: 0,
    lossCount: 0,
    readyAt: 0,
    ...overrides,
} as Pet);

// petArtUrl reads the env var per call, so stubbing it needs no module reload:
// re-importing per test forced resetModules and a dynamic import, which under a
// full parallel run was slow enough to time out at random.
const loadPetArt = async () => PetArt;

beforeEach(() => {
    vi.stubEnv('VITE_IMAGE_SERVICE_URL', SERVICE);
});

afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
});

describe('PetArt', () => {
    it('requests the pet image from the configured service', async () => {
        const PetArt = await loadPetArt();
        render(<PetArt pet={pet()} />);

        expect(screen.getByRole('img')).toHaveAttribute('src', `${SERVICE}/image/evm/7.png?v=9&d=1l3t5xz`);
    });

    it('addresses a Solana pet by its Core asset pubkey, as the service expects', async () => {
        const PetArt = await loadPetArt();
        const asset = 'So11111111111111111111111111111111111111112';
        render(<PetArt pet={pet({ chain: 'solana', assetKey: asset })} />);

        expect(screen.getByRole('img')).toHaveAttribute('src', `${SERVICE}/image/solana/${asset}.png?v=9&d=1l3t5xz`);
    });

    // Progressive enhancement: nothing configured means nothing changes.
    it('shows the emoji when no service is configured', async () => {
        vi.stubEnv('VITE_IMAGE_SERVICE_URL', '');
        const PetArt = await loadPetArt();
        render(<PetArt pet={pet()} />);

        expect(screen.queryByRole('img')).toBeNull();
        expect(screen.getByText('🐉')).toBeInTheDocument(); // DNA pair 0 is 07, and 7 % 6 == 1 (water)
    });

    it('shows the emoji for a Solana pet with no asset key to look up', async () => {
        const PetArt = await loadPetArt();
        render(<PetArt pet={pet({ chain: 'solana', assetKey: undefined })} />);

        expect(screen.queryByRole('img')).toBeNull();
    });

    // Art is generated on demand, so the first request for a pet can take seconds. A
    // spinner holds the frame for that wait rather than the emoji: the emoji is the
    // final answer for a pet with no art, and showing it here presented a placeholder
    // as the finished thing and then swapped it under the reader.
    it('shows a spinner, not the emoji, until the image has loaded', async () => {
        const PetArt = await loadPetArt();
        const { container } = render(<PetArt pet={pet()} />);

        expect(container.querySelector('[class*="spinner"]')).not.toBeNull();
        expect(screen.queryByText('🐉')).toBeNull();
        expect(screen.getByRole('img')).toHaveStyle({ opacity: '0' });

        fireEvent.load(screen.getByRole('img'));
        expect(container.querySelector('[class*="spinner"]')).toBeNull();
        expect(screen.getByRole('img')).toHaveStyle({ opacity: '1' });
    });

    // The spinner is scenery, and the image already carries the pet's name as alt text.
    it('hides the spinner from assistive technology', async () => {
        const PetArt = await loadPetArt();
        const { container } = render(<PetArt pet={pet()} />);

        expect(container.querySelector('[class*="spinner"]')?.closest('[aria-hidden]')).not.toBeNull();
    });

    // loading="lazy" defers until the element nears the viewport, so the image
    // must keep a layout box while hidden. display:none would leave nothing to
    // intersect, and the image could never load at all.
    it('hides the loading image with opacity, never display:none', async () => {
        const PetArt = await loadPetArt();
        render(<PetArt pet={pet()} />);

        const image = screen.getByRole('img');
        expect(image).toHaveAttribute('loading', 'lazy');
        expect(image).not.toHaveStyle({ display: 'none' });
    });

    // The service answers 503 with Retry-After while a pet's art generates, but an
    // <img> only reports that it failed. Retrying once covers the first viewer of
    // a cold pet, who would otherwise see the emoji until they reloaded.
    it('retries once before giving up, matching the service Retry-After', async () => {
        vi.useFakeTimers();
        try {
            const PetArt = await loadPetArt();
            render(<PetArt pet={pet()} />);

            fireEvent.error(screen.getByRole('img'));
            // Still trying: the emoji shows, but the image has not been abandoned.
            expect(screen.getByRole('img')).toBeInTheDocument();

            act(() => { vi.advanceTimersByTime(30_000); });
            expect(screen.getByRole('img')).toBeInTheDocument();

            // Second failure is final; a broken image must not retry forever.
            fireEvent.error(screen.getByRole('img'));
            expect(screen.queryByRole('img')).toBeNull();
            expect(screen.getByText('🐉')).toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });

    it('starts over for another pet swapped into the same place, rather than keeping a failure', async () => {
        vi.useFakeTimers();
        try {
            const PetArt = await loadPetArt();
            const { rerender } = render(<PetArt pet={pet()} />);
            fireEvent.error(screen.getByRole('img'));
            act(() => { vi.advanceTimersByTime(30_000); });
            fireEvent.error(screen.getByRole('img'));
            expect(screen.queryByRole('img')).toBeNull();

            rerender(<PetArt pet={pet({ id: '8', name: 'Bolt' })} />);

            // The new pet's own picture, and loading rather than already shown.
            expect(screen.getByRole('img', { name: 'Bolt' })).toHaveStyle({ opacity: '0' });
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not leave a timer behind when unmounted mid-retry', async () => {
        vi.useFakeTimers();
        try {
            const PetArt = await loadPetArt();
            const { unmount } = render(<PetArt pet={pet()} />);

            fireEvent.error(screen.getByRole('img'));
            unmount();

            // A gallery scrolling away must not fire state updates afterwards.
            expect(() => act(() => { vi.advanceTimersByTime(60_000); })).not.toThrow();
        } finally {
            vi.useRealTimers();
        }
    });

    it('tolerates a trailing slash on the configured URL', async () => {
        vi.stubEnv('VITE_IMAGE_SERVICE_URL', `${SERVICE}/`);
        const PetArt = await loadPetArt();
        render(<PetArt pet={pet()} />);

        expect(screen.getByRole('img')).toHaveAttribute('src', `${SERVICE}/image/evm/7.png?v=9&d=1l3t5xz`);
    });

    it('labels the image with the pet name, so the card is readable to a screen reader', async () => {
        const PetArt = await loadPetArt();
        render(<PetArt pet={pet({ name: 'Ada' })} />);

        expect(screen.getByRole('img')).toHaveAttribute('alt', 'Ada');
    });

    it('turns the painting round when mirrored, and leaves the emoji as it is', async () => {
        const PetArt = await loadPetArt();
        const { unmount } = render(<PetArt pet={pet()} mirror />);
        expect(screen.getByRole('img').style.transform).toBe('scaleX(-1)');
        unmount();

        render(<PetArt pet={pet()} />);
        expect(screen.getByRole('img').style.transform).toBe('');
    });

    it('mirrors a filling painting too, as the battle setup stands it', async () => {
        const PetArt = await loadPetArt();
        render(<PetArt pet={pet()} fill mirror />);
        expect(screen.getByRole('img').style.transform).toBe('scaleX(-1)');
    });

    describe('pose sheets', () => {
        beforeEach(() => {
            sheets.on = true;
        });
        afterEach(() => {
            sheets.on = false;
        });

        // A 3.0 (EVM) pet's species id is its body plus eight times its animal (petVisualTraits).
        const animal = (body: number, which: number) => pet({ speciesId: body + 8 * which });

        it('names the species of a pet that has a pose sheet, and no other', () => {
            expect(petSpecies(animal(2, 0))).toBe('fox');
            expect(petSpecies(animal(4, 13))).toBe('komodo-dragon');
            expect(petSpecies(pet({ dna: 'not dna' as unknown as bigint }))).toBeNull();
        });

        it('draws a pet in the pose asked for as one picture, with its moods decoded ahead', () => {
            const { container } = render(<PetArt pet={animal(2, 0)} fill pose="sleep" warm />);
            const pictures = container.querySelectorAll('img');
            expect(pictures).toHaveLength(1);
            expect(pictures[0].getAttribute('src')).toContain('fox/sleep');
        });

        // Where the feet fall in the frame differs by species: a manta ray's frame ends far below
        // it, an ibis's just under its toes. Standing whole, each is moved onto the one footline
        // every pedestal and tile is placed from, so none floats over its ground.
        it('stands a whole picture on the shared footline, whatever its species', async () => {
            const { FOOTLINE, poseSheetFor } = await import('@components/game/pose-sheets');
            const shifts = [animal(5, 10), animal(5, 14)].map((p) => {
                const { container, unmount } = render(<PetArt pet={p} whole />);
                const img = container.querySelector('img')!;
                const { sheet } = poseSheetFor({ body: 5, animal: p.speciesId! >> 3 } as never)!;
                expect(img.style.translate).toBe(`0 ${((FOOTLINE - sheet.foot) * 100).toFixed(1)}%`);
                unmount();
                return parseFloat(img.style.translate.split(' ')[1]!);
            });
            // The manta ray (its feet highest in its frame) moves down further than the ibis.
            expect(shifts[0]).toBeGreaterThan(shifts[1]!);
            expect(shifts[0]).toBeGreaterThan(20);
        });

        // The summon dialog's round portal has no ground: there the footline put a manta ray down
        // in the curve, clipped.
        it('keeps a whole picture centred where there is no ground to stand on', () => {
            const { container } = render(<PetArt pet={animal(5, 10)} fill whole grounded={false} />);
            expect(container.querySelector('img')!.style.translate).toBe('');
        });

        it('zooms a portrait on the animal rather than moving it', () => {
            const { container } = render(<PetArt pet={animal(2, 0)} fill />);
            const img = container.querySelector('img')!;
            expect(img.style.translate).toBe('');
            expect(img.style.scale).not.toBe('');
        });
    });

    describe('fill', () => {
        it('sizes to 1em by default, inheriting the surrounding avatar font-size', async () => {
            const PetArt = await loadPetArt();
            render(<PetArt pet={pet()} />);

            expect(screen.getByRole('img')).toHaveStyle({ width: '1em', height: '1em' });
        });

        it('covers the positioned ancestor when filling', async () => {
            const PetArt = await loadPetArt();
            render(<PetArt pet={pet()} fill />);

            expect(screen.getByRole('img')).toHaveStyle({
                position: 'absolute',
                width: '100%',
                height: '100%',
                objectFit: 'cover',
            });
        });

        it('puts the caller class on the emoji, not on a wrapper around the image', async () => {
            // The trap this guards: `.avatar` carries a drop-shadow and an
            // animated transform. Both make an element a containing block for
            // absolutely positioned descendants, so wrapping PetArt in it
            // trapped the filling image at emoji size and the art never reached
            // the frame. The class has to land on the glyph.
            //
            // Checked on the failed path, because that is when the emoji renders now.
            vi.useFakeTimers();
            try {
                const PetArt = await loadPetArt();
                const { container } = render(
                    <PetArt pet={pet()} fill emojiClassName="avatar-cls" />,
                );

                fireEvent.error(screen.getByRole('img'));
                act(() => { vi.advanceTimersByTime(30_000); });
                fireEvent.error(screen.getByRole('img'));

                expect(screen.getByText('🐉')).toHaveClass('avatar-cls');
                expect(container.querySelector('.avatar-cls img')).toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });

        it('does not put the caller glyph class on the loading spinner', async () => {
            // That class carries glyph decoration (size, glow, float); a spinner
            // wearing it reads as a rendering bug rather than as progress.
            const PetArt = await loadPetArt();
            const { container } = render(
                <PetArt pet={pet()} fill emojiClassName="avatar-cls" />,
            );

            expect(container.querySelector('.avatar-cls')).toBeNull();
            expect(container.querySelector('[class*="spinner"]')).not.toBeNull();
        });

        it('still falls back to the emoji when filling and the image fails', async () => {
            // Filling changes only the image. A pet whose art never loads must
            // still get its emoji, at the caller's font-size rather than
            // stretched across the frame the art would have covered.
            vi.useFakeTimers();
            try {
                const PetArt = await loadPetArt();
                render(<PetArt pet={pet()} fill />);

                fireEvent.error(screen.getByRole('img'));
                act(() => { vi.advanceTimersByTime(30_000); });
                fireEvent.error(screen.getByRole('img'));

                expect(screen.queryByRole('img')).toBeNull();
                expect(screen.getByText('🐉')).toBeInTheDocument();
            } finally {
                vi.useRealTimers();
            }
        });
    });
});
