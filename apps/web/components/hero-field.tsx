"use client";

import { useEffect, useRef } from "react";

type Cell = {
  x: number;
  y: number;
  size: number;
  alpha: number;
  distance: number;
  phase: number;
  speed: number;
};

type Cluster = {
  x: number;
  y: number;
  width: number;
  height: number;
  seed: number;
  flipX?: boolean;
  flipY?: boolean;
};

const RADIUS = 150;
const SHADOW_OFFSET = 4;
const MAX_PUSH = 3.5;
const TAU = Math.PI * 2;
const AMBIENT_START = 0.55;

const hash = (x: number, y: number, seed: number): number => {
  let value = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263) + Math.imul(seed + 1, 1442695041);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
};

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

// Keep the corner-side half of each cluster stable; cells toward the
// page-centre edge fade on their own seeded, seconds-long cycles.
const ambientVisibility = (cell: Cell, time: number): number => {
  if (cell.distance <= AMBIENT_START) return 1;

  const depth = smoothstep(AMBIENT_START, 1, cell.distance);
  const wave = 0.5 - 0.5 * Math.cos(time * cell.speed + cell.phase);

  return 1 - depth * wave;
};

const buildCells = (width: number, height: number): Cell[] => {
  const cellSize = width < 640 ? 18 : width < 1100 ? 20 : 22;

  const clusters: Cluster[] = [
    {
      x: 0,
      y: 0,
      width: Math.min(360, width * 0.25),
      height: Math.min(280, height * 0.30, width * 0.34),
      seed: 11,
    },
    {
      x: width - Math.min(360, width * 0.25),
      y: height - Math.min(280, height * 0.30, width * 0.34),
      width: Math.min(360, width * 0.25),
      height: Math.min(280, height * 0.30, width * 0.34),
      seed: 29,
      flipX: true,
      flipY: true,
    },
  ];

  const cells: Cell[] = [];

  for (const cluster of clusters) {
    const columns = Math.ceil(cluster.width / cellSize);
    const rows = Math.ceil(cluster.height / cellSize);

    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const nx = (column + 0.5) / columns;
        const ny = (row + 0.5) / rows;
        const dx = cluster.flipX ? 1 - nx : nx;
        const dy = cluster.flipY ? 1 - ny : ny;

        // Course noise breaks up the radial envelope so the cluster edge
        // stays ragged instead of becoming a smooth quarter-circle.
        const edgeNoise = (hash(column >> 1, row >> 1, cluster.seed + 7) - 0.5) * 0.1;
        const distance = Math.min(1, Math.sqrt(dx * dx + dy * dy) / Math.SQRT2 + edgeNoise);
        const density = 1 - smoothstep(0.04, 1, distance);
        const presence = hash(column, row, cluster.seed);

        if (presence > density * 0.88 + 0.02) continue;

        const alphaRoll = hash(column, row, cluster.seed + 5);
        const brightRoll = hash(column, row, cluster.seed + 11);
        const alpha = brightRoll > 0.96 ? 0.34 : 0.06 + alphaRoll * 0.16;
        // A 6–14s period and full-turn phase offset keep neighbouring cells
        // from ever pulsing in lockstep.
        const phase = hash(column, row, cluster.seed + 17) * TAU;
        const period = 6 + hash(column, row, cluster.seed + 23) * 8;

        cells.push({
          x: cluster.x + column * cellSize,
          y: cluster.y + row * cellSize,
          size: cellSize,
          alpha,
          distance,
          phase,
          speed: TAU / period,
        });
      }
    }
  }

  return cells;
};

export const HeroField = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const context = canvas.getContext("2d");
    if (!context) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(pointer: fine)");

    let width = 0;
    let height = 0;
    let dpr = 1;
    let cells: Cell[] = [];
    let frame = 0;
    let lastFrameTime = 0;
    let ambientTime = 0;
    let pointerBound = false;
    // False while the hero is scrolled out of view: no frames are drawn then.
    let onScreen = true;
    let colors = {
      ink: "#e8eaeb",
      ground: "#08090a",
    };

    // The canvas cannot resolve CSS variables itself, so read the active
    // theme's tokens whenever the theme changes.
    const readColors = () => {
      const styles = window.getComputedStyle(document.documentElement);
      colors = {
        ink: styles.getPropertyValue("--wall-ink").trim() || colors.ink,
        ground: styles.getPropertyValue("--wall-bg").trim() || colors.ground,
      };
    };

    readColors();

    const pointer = {
      x: -10_000,
      y: -10_000,
      targetX: -10_000,
      targetY: -10_000,
      active: false,
      strength: 0,
    };

    const draw = (time: number | null) => {
      if (!width || !height) return;

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      context.lineWidth = 1;
      context.strokeStyle = colors.ink;
      context.fillStyle = colors.ground;

      const lifted: Array<{
        cell: Cell;
        alpha: number;
        pushX: number;
        pushY: number;
        strength: number;
      }> = [];
      const pointerNear = pointer.strength > 0.001;

      for (const cell of cells) {
        const ambient = time === null ? 1 : ambientVisibility(cell, time);
        const alpha = cell.alpha * ambient;

        if (pointerNear) {
          const centerX = cell.x + cell.size / 2;
          const centerY = cell.y + cell.size / 2;
          const distanceX = centerX - pointer.x;
          const distanceY = centerY - pointer.y;
          const distance = Math.hypot(distanceX, distanceY);
          const falloff = Math.max(0, 1 - distance / RADIUS);
          const influence = falloff * falloff * (3 - 2 * falloff) * pointer.strength;

          if (influence > 0.015) {
            const safeDistance = distance || 1;
            lifted.push({
              cell,
              alpha,
              pushX: (distanceX / safeDistance) * MAX_PUSH * influence,
              pushY: (distanceY / safeDistance) * MAX_PUSH * influence,
              strength: influence,
            });
            continue;
          }
        }

        context.globalAlpha = alpha;
        context.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.size - 1, cell.size - 1);
      }

      for (const item of lifted) {
        const { cell, alpha, pushX, pushY, strength } = item;

        // A translucent offset plate gives the lifted square a visible
        // physical edge against the ground.
        context.globalAlpha = 0.07 + strength * 0.1;
        context.fillStyle = colors.ink;
        context.fillRect(
          cell.x + SHADOW_OFFSET + pushX,
          cell.y + SHADOW_OFFSET + pushY,
          cell.size,
          cell.size,
        );

        context.globalAlpha = 1;
        context.fillStyle = colors.ground;
        context.fillRect(cell.x + pushX, cell.y + pushY, cell.size, cell.size);

        context.globalAlpha = Math.min(1, alpha + 0.28 + strength * 0.42);
        context.strokeStyle = colors.ink;
        context.strokeRect(
          cell.x + 0.5 + pushX,
          cell.y + 0.5 + pushY,
          cell.size - 1,
          cell.size - 1,
        );
      }

      context.globalAlpha = 1;
    };

    const easePointer = () => {
      pointer.x += (pointer.targetX - pointer.x) * 0.22;
      pointer.y += (pointer.targetY - pointer.y) * 0.22;
      pointer.strength += ((pointer.active ? 1 : 0) - pointer.strength) * 0.18;
    };

    const tick = (now: number) => {
      frame = 0;

      if (reduceMotion.matches || document.hidden || !onScreen) return;

      // Clamp the step so resuming after a pause never jumps the cycle.
      const delta = lastFrameTime ? Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000)) : 0;
      lastFrameTime = now;
      ambientTime += delta;

      easePointer();
      draw(ambientTime);

      frame = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (frame || reduceMotion.matches || document.hidden || !onScreen) return;
      lastFrameTime = 0;
      frame = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      lastFrameTime = 0;
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      cells = buildCells(width, height);

      draw(reduceMotion.matches ? null : ambientTime);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;

      const rect = canvas.getBoundingClientRect();
      const nextX = event.clientX - rect.left;
      const nextY = event.clientY - rect.top;

      if (!pointer.active) {
        pointer.x = nextX;
        pointer.y = nextY;
      }

      pointer.targetX = nextX;
      pointer.targetY = nextY;
      pointer.active = true;
      startLoop();
    };

    const onPointerLeave = () => {
      pointer.active = false;
      startLoop();
    };

    const onVisibility = () => {
      if (document.hidden) {
        pointer.active = false;
        stopLoop();
        return;
      }
      startLoop();
    };

    const bindPointer = () => {
      if (pointerBound || reduceMotion.matches || !finePointer.matches) return;
      pointerBound = true;
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onPointerLeave);
      window.addEventListener("blur", onPointerLeave);
    };

    const unbindPointer = () => {
      pointer.active = false;
      pointer.strength = 0;

      if (!pointerBound) return;
      pointerBound = false;
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", onPointerLeave);
    };

    const onPreferenceChange = () => {
      if (reduceMotion.matches || !finePointer.matches) {
        unbindPointer();
      } else {
        bindPointer();
      }

      if (reduceMotion.matches) {
        stopLoop();
        draw(null);
      } else if (document.hidden) {
        stopLoop();
      } else {
        draw(ambientTime);
        startLoop();
      }
    };

    const observer = new ResizeObserver(build);
    observer.observe(canvas);

    const viewObserver = new IntersectionObserver(([entry]) => {
      onScreen = Boolean(entry?.isIntersecting);
      if (onScreen) startLoop();
      else stopLoop();
    });
    viewObserver.observe(canvas);

    const themeObserver = new MutationObserver(() => {
      readColors();
      draw(reduceMotion.matches ? null : ambientTime);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    build();
    bindPointer();
    document.addEventListener("visibilitychange", onVisibility);
    startLoop();

    reduceMotion.addEventListener("change", onPreferenceChange);
    finePointer.addEventListener("change", onPreferenceChange);

    return () => {
      observer.disconnect();
      viewObserver.disconnect();
      themeObserver.disconnect();
      reduceMotion.removeEventListener("change", onPreferenceChange);
      finePointer.removeEventListener("change", onPreferenceChange);
      document.removeEventListener("visibilitychange", onVisibility);
      stopLoop();
      unbindPointer();
    };
  }, []);

  return <canvas ref={canvasRef} className="hero-field" aria-hidden="true" />;
};
