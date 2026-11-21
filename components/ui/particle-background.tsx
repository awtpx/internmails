'use client';

import { useEffect, useRef } from 'react';

interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  alpha: number;
}

const DARK_PALETTE = [
  '49, 134, 255',  // --color-41 (#3186FF)
  '26, 115, 232',  // --color-10 (#1A73E8)
  '24, 128, 56',   // --color-22 (#188038)
  '255, 255, 255', // --color-3  (#FFFFFF)
];
const LIGHT_PALETTE = [
  '26, 115, 232',  // --color-10 (#1A73E8)
  '49, 134, 255',  // --color-41 (#3186FF)
  '24, 128, 56',   // --color-22 (#188038)
  '106, 106, 113', // --color-11 (#6A6A71)
];

/**
 * Lightweight ambient constellation / particle background.
 */
export function ParticleBackground({ theme = 'dark' }: { theme?: 'dark' | 'light' }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
    const lineRgb = theme === 'dark' ? '255, 255, 255' : '205, 212, 220';
    const lineMaxAlpha = theme === 'dark' ? 0.12 : 0.45;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId = 0;

    const pointer = { x: -9999, y: -9999, active: false };
    const dots: Dot[] = [];

    const seedDots = () => {
      dots.length = 0;
      const count = Math.min(72, Math.max(28, Math.floor((width * height) / 22000)));
      for (let i = 0; i < count; i++) {
        const speed = 0.18 + Math.random() * 0.28;
        const angle = Math.random() * Math.PI * 2;
        dots.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: 1.3 + Math.random() * 1.7,
          color: palette[i % palette.length],
          alpha: theme === 'dark' ? (i % 4 === 3 ? 0.38 : 0.5) : i % 4 === 3 ? 0.28 : 0.36,
        });
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedDots();
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      const maxDist = Math.min(145, Math.max(100, width * 0.1));

      for (let i = 0; i < dots.length; i++) {
        const a = dots[i];
        if (!reducedMotion) {
          if (pointer.active) {
            const dx = a.x - pointer.x;
            const dy = a.y - pointer.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 1 && distSq < 19600) {
              const dist = Math.sqrt(distSq);
              const force = (140 - dist) / 140;
              a.x += (dx / dist) * force * 0.9;
              a.y += (dy / dist) * force * 0.9;
            }
          }

          a.x += a.vx;
          a.y += a.vy;

          if (a.x < -12) a.x = width + 12;
          else if (a.x > width + 12) a.x = -12;
          if (a.y < -12) a.y = height + 12;
          else if (a.y > height + 12) a.y = -12;
        }

        // Draw subtle constellation lines to nearby particles.
        for (let j = i + 1; j < dots.length; j++) {
          const b = dots[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < maxDist) {
            const lineAlpha = (1 - dist / maxDist) * lineMaxAlpha;
            ctx.strokeStyle = `rgba(${lineRgb}, ${lineAlpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }

        ctx.fillStyle = `rgba(${a.color}, ${a.alpha})`;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const onMove = (e: MouseEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const onLeave = () => {
      pointer.active = false;
    };

    resize();
    drawFrame();

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mouseleave', onLeave);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseleave', onLeave);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
