import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { Flip } from 'gsap/Flip';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useRef } from 'react';

gsap.registerPlugin(useGSAP, Flip, ScrollTrigger);
gsap.defaults({ ease: 'power2.out', duration: 0.5 });

export { Flip, gsap, ScrollTrigger, useGSAP };

/** Every animation checks this first. Environments without matchMedia (tests) also get no motion. */
export const prefersMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: no-preference)').matches;

/**
 * A number that counts from its previous value to the new one. React renders the final text first, so
 * the value is correct without animation and for screen readers; GSAP only rewrites the same text node.
 */
export function AnimatedNumber({ value, format }: { value: number | null; format: (n: number | null) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);

  useGSAP(
    () => {
      const from = previous.current;
      previous.current = value;
      const node = ref.current?.firstChild;
      if (!node || from === null || value === null || from === value || !prefersMotion()) return;
      const state = { n: from };
      gsap.to(state, {
        n: value,
        duration: 0.7,
        ease: 'power3.out',
        onUpdate: () => void (node.nodeValue = format(state.n)),
        onComplete: () => void (node.nodeValue = format(value)),
      });
    },
    { dependencies: [value] },
  );

  return <span ref={ref}>{format(value)}</span>;
}
