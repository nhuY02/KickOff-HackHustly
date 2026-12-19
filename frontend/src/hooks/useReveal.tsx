import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
  type ReactNode,
} from 'react';

type RevealPhase = 'static' | 'pending' | 'in' | 'done';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export interface RevealProps {
  /** Base delay CSS token (e.g. 'var(--reveal-delay-1)'). */
  delay?: string;
  /** Item order inside a staggered list (0-based). */
  index?: number;
  /** Optional HTML tag or element type (default: 'div'). */
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  id?: string;
  onAnimationEnd?: () => void;
  children: ReactNode;
}

/**
 * Pure display wrapper for staggered entrance + one-shot lazy scroll reveal.
 * - Defaults to visible (`static`) if JS fails or IntersectionObserver is unavailable.
 * - Animates only `opacity` and `transform` via CSS tokens (zero CLS).
 * - Never replays after revealing once.
 * - Respects `prefers-reduced-motion`.
 */
export function Reveal({
  delay = '0ms',
  index = 0,
  as: Tag = 'div',
  className = '',
  style,
  id,
  onAnimationEnd,
  children,
}: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);
  const revealedOnceRef = useRef(false);
  const [phase, setPhase] = useState<RevealPhase>('static');

  useEffect(() => {
    if (revealedOnceRef.current) return;
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      revealedOnceRef.current = true;
      setPhase('done');
      return;
    }
    const el = ref.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const isInViewport = rect.top < vh && rect.bottom > 0;

    if (isInViewport) {
      revealedOnceRef.current = true;
      setPhase('in');
      return;
    }

    setPhase('pending');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && !revealedOnceRef.current) {
            revealedOnceRef.current = true;
            setPhase('in');
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const phaseClass =
    phase === 'pending'
      ? 'reveal-pending'
      : phase === 'in'
        ? 'reveal-in'
        : phase === 'done'
          ? 'reveal-done'
          : '';

  const motionStyle: CSSProperties = {
    ...style,
    ['--reveal-delay' as string]: delay,
    ['--reveal-index' as string]: index,
  };

  return (
    <Tag
      ref={ref}
      id={id}
      className={`reveal ${phaseClass} ${className}`.trim()}
      style={motionStyle}
      onAnimationEnd={(e: AnimationEvent) => {
        if (e.target === e.currentTarget) {
          if (phase === 'in') setPhase('done');
          onAnimationEnd?.();
        }
      }}
    >
      {children}
    </Tag>
  );
}

/**
 * Pure visual highlight helper driven by CSS token animation (`--motion-highlight-dur`).
 * Does not alter underlying click handlers or business logic.
 */
export function useInteractionHighlight() {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const highlight = useCallback((key: string) => {
    setActiveKey(null);
    requestAnimationFrame(() => {
      setActiveKey(key);
    });
  }, []);

  const clearHighlight = useCallback(() => {
    setActiveKey(null);
  }, []);

  return { activeKey, highlight, clearHighlight };
}
