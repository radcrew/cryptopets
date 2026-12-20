import { useEffect, useState } from 'react';

/** How many colours are read down the painting's edges. */
const ROWS = 8;
/** How wide the tiny copy the colours are read from is: its outer columns are the edges. */
const COLUMNS = 16;

/**
 * The colours down a painting's left and right edges, top to bottom, read off a tiny copy of it
 * once it has loaded, so the ground round the painting can carry on its sky and its sea of clouds
 * wherever the painting stops short of the scene's edge. Null until then, and where a canvas
 * cannot be read (tests).
 */
export const usePaintingEdges = (src: string): readonly string[] | null => {
    const [edges, setEdges] = useState<readonly string[] | null>(null);

    useEffect(() => {
        let live = true;
        const img = new Image();
        const sample = () => {
            const canvas = document.createElement('canvas');
            canvas.width = COLUMNS;
            canvas.height = ROWS;
            const g = canvas.getContext('2d', { willReadFrequently: true });
            if (!g || !live) return;
            g.imageSmoothingQuality = 'high';
            g.drawImage(img, 0, 0, COLUMNS, ROWS);
            const { data } = g.getImageData(0, 0, COLUMNS, ROWS);
            const colours = Array.from({ length: ROWS }, (_, y) => {
                const left = y * COLUMNS * 4;
                const right = left + (COLUMNS - 1) * 4;
                const mix = [0, 1, 2].map((c) =>
                    Math.round((data[left + c] + data[right + c]) / 2),
                );
                return `rgb(${mix.join(' ')})`;
            });
            setEdges(colours);
        };
        img.src = src;
        // Decoded off the main thread before it is drawn: drawing a painting that has only
        // loaded decodes all of it there at once, just as the Sky Islands first appear.
        const ready =
            typeof img.decode === 'function'
                ? img.decode()
                : new Promise<void>((resolve) => {
                      img.onload = () => resolve();
                  });
        ready.then(sample, () => undefined);
        return () => {
            live = false;
            img.onload = null;
        };
    }, [src]);

    return edges;
};

/** The ground round a painting placed `top` pixels down a scene `height` tall and `size` tall
 *  itself: its edge colours at their heights on the painting, held beyond it. */
export const groundFor = (edges: readonly string[], top: number, size: number, height: number) =>
    `linear-gradient(180deg, ${edges
        .map(
            (colour, i) =>
                `${colour} ${(
                    ((top + ((i + 0.5) / edges.length) * size) / Math.max(1, height)) *
                    100
                ).toFixed(2)}%`,
        )
        .join(', ')})`;
