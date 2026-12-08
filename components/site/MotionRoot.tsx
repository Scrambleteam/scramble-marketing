"use client";

import { useEffect } from "react";

/**
 * One small client island that brings the server-rendered homepage to life.
 * Everything is driven by data attributes + CSS variables, so the markup stays
 * plain and the page still reads fine with JavaScript off.
 *
 *  data-reveal            fades/rises in once when scrolled into view (sets data-in)
 *  data-progress="exit"   --p: 0 → 1 as the element scrolls up out of view (hero)
 *  data-progress="words"  --p: 0 → 1 while the element passes through the middle of the screen
 *  data-progress="sticky" --p: 0 → 1 across a tall section with a sticky child
 *  data-tilt              --rx/--ry follow the pointer (3D tilt)
 *  data-spot              --mx/--my follow the pointer (spotlight glow)
 *
 * Honours prefers-reduced-motion: reveals show at once and progress is pinned.
 */
export default function MotionRoot() {
  useEffect(() => {
    const doc = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    doc.classList.add("motion-ready");

    const reveals = document.querySelectorAll<HTMLElement>("[data-reveal]");
    const progressEls = [...document.querySelectorAll<HTMLElement>("[data-progress]")];

    if (reduce) {
      reveals.forEach((el) => (el.dataset.in = ""));
      progressEls.forEach((el) => el.style.setProperty("--p", el.dataset.progress === "exit" ? "0" : "1"));
      return () => doc.classList.remove("motion-ready");
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.in = "";
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    reveals.forEach((el) => io.observe(el));

    const clamp = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      for (const el of progressEls) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -vh || r.top > vh * 2) continue;
        let p = 0;
        const mode = el.dataset.progress;
        if (mode === "exit") p = -r.top / Math.max(r.height * 0.75, 1);
        else if (mode === "sticky") p = -r.top / Math.max(r.height - vh, 1);
        else p = (vh * 0.85 - r.top) / Math.max(r.height + vh * 0.35, 1);
        el.style.setProperty("--p", clamp(p).toFixed(4));
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const t = e.target as Element | null;
      const tilt = t?.closest<HTMLElement>("[data-tilt]");
      if (tilt) {
        const r = tilt.getBoundingClientRect();
        tilt.style.setProperty("--ry", `${(((e.clientX - r.left) / r.width) - 0.5) * 8}deg`);
        tilt.style.setProperty("--rx", `${(0.5 - (e.clientY - r.top) / r.height) * 6}deg`);
      }
      const spot = t?.closest<HTMLElement>("[data-spot]");
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--mx", `${e.clientX - r.left}px`);
        spot.style.setProperty("--my", `${e.clientY - r.top}px`);
      }
    };
    const onLeave = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (el?.hasAttribute?.("data-tilt")) {
        el.style.setProperty("--rx", "0deg");
        el.style.setProperty("--ry", "0deg");
      }
    };
    document.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerleave", onLeave, true);

    return () => {
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      document.removeEventListener("pointermove", onPointer);
      document.removeEventListener("pointerleave", onLeave, true);
      doc.classList.remove("motion-ready");
    };
  }, []);

  return null;
}
