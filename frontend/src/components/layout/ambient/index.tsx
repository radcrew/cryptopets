import React, { useEffect, useRef } from 'react';

import styles from './index.module.css';
import { prefersStill, savingData } from '@components/game/can-draw';

/** Warm motes of sunlit dust and pollen, as the home painting's motes are: the cyan, violet and
 *  pink sparks of the old night theme read as neon over the daylit island paintings. */
const PARTICLE_COLORS = ['#fff4d6', '#ffe08a', '#ffd2a1'] as const;
const PARTICLE_COUNT = 36;

type Particle = {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    color: string;
    alpha: number;
    life: number;
    maxLife: number;
};

const makeParticle = (width: number, height: number): Particle => ({
    x: Math.random() * width,
    y: Math.random() * height,
    vx: (Math.random() - 0.5) * 0.35,
    vy: -(Math.random() * 0.55 + 0.15),
    r: Math.random() * 1.6 + 0.4,
    color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)],
    alpha: Math.random() * 0.55 + 0.12,
    life: Math.random(),
    maxLife: Math.random() * 0.75 + 0.45,
});

/**
 * Ambient background for the app shell: warm motes drifting up over a page's painting. Purely
 * decorative and pointer-events:none, so it never intercepts interaction. Under reduced motion, or when the
 * browser asks to save data, it draws a single still frame instead of looping.
 */
const Ambient: React.FC = () => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let particles: Particle[] = [];

        const still = prefersStill() || savingData();

        const resize = () => {
            const w = canvas.offsetWidth || window.innerWidth;
            const h = canvas.offsetHeight || window.innerHeight;
            canvas.width = w;
            canvas.height = h;
            particles = Array.from({ length: PARTICLE_COUNT }, () => makeParticle(w, h));
            // Setting canvas.width clears it; the animation loop repaints on its own,
            // but the still frame must be redrawn here.
            if (still) draw(false);
        };

        const draw = (advance: boolean) => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            for (const p of particles) {
                if (advance) {
                    p.life -= 0.0025;
                    if (p.life <= 0) {
                        p.x = Math.random() * canvas.width;
                        p.y = canvas.height + 5;
                        p.life = p.maxLife;
                        p.alpha = Math.random() * 0.55 + 0.12;
                    }
                    p.x += p.vx;
                    p.y += p.vy;
                }
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                ctx.fillStyle = p.color;
                ctx.globalAlpha = p.alpha * (p.life / p.maxLife);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        };

        resize();

        if (still) {
            // resize() painted the static frame and repaints it on every resize.
            window.addEventListener('resize', resize);
            return () => window.removeEventListener('resize', resize);
        }

        let raf = 0;
        const tick = () => {
            draw(true);
            raf = requestAnimationFrame(tick);
        };
        tick();
        window.addEventListener('resize', resize);

        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('resize', resize);
        };
    }, []);

    return (
        <div className={styles.ambient} aria-hidden="true">
            <canvas ref={canvasRef} className={styles.canvas} />
        </div>
    );
};

export default Ambient;
