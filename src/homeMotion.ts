import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export function mountHomeMotion(root: HTMLElement) {
  const motion = gsap.matchMedia(root);
  motion.add('(prefers-reduced-motion: no-preference)', () => {
    gsap.to('.hero-art', {
      yPercent: 18,
      scale: 1.09,
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
    });
    root.querySelectorAll('.reveal').forEach(element => {
      gsap.from(element, {
        opacity: 0, y: 26, duration: .75,
        scrollTrigger: { trigger: element, start: 'top 92%', once: true },
      });
    });
  });
  return () => motion.revert();
}
