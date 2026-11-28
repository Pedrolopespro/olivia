/**
 * AiOrb — indicador animado do estado do assistente (sobre `thinking-orbs`).
 * Adaptado do componente original (shadcn/Tailwind) para o OLIVIA, que usa Astryx/StyleX:
 * - as classes Tailwind de tamanho viraram estilo inline (sem Tailwind no projeto);
 * - os tons leem primeiro os tokens do tema Astryx (--color-accent, --color-warning, --color-error, --color-text-secondary),
 *   com os nomes shadcn como reserva;
 * - rótulos em português.
 */
import {clsx, type ClassValue} from 'clsx';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {type ComponentProps, type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {type OrbState, ThinkingOrb} from 'thinking-orbs';

const cn = (...inputs: ClassValue[]) => clsx(inputs);

export const AI_ORB_STATES = ['idle', 'listening', 'thinking', 'reasoning', 'tool-call', 'tool-result', 'streaming', 'waiting-approval', 'error', 'done'] as const;
export type AiOrbState = (typeof AI_ORB_STATES)[number];
export type AiOrbTone = 'muted' | 'primary' | 'attention' | 'critical';

type OrbVisual = {orb: OrbState; tone: AiOrbTone; speed: number; paused: boolean; settles: boolean};
const CALM = 0.6;
const VISUALS: Record<AiOrbState, OrbVisual> = {
  done: {orb: 'breathing', paused: false, settles: true, speed: CALM, tone: 'primary'},
  error: {orb: 'breathing', paused: true, settles: false, speed: 1, tone: 'critical'},
  idle: {orb: 'breathing', paused: false, settles: true, speed: CALM, tone: 'primary'},
  listening: {orb: 'listening', paused: false, settles: true, speed: 1, tone: 'primary'},
  reasoning: {orb: 'solving', paused: false, settles: false, speed: 1, tone: 'primary'},
  streaming: {orb: 'composing', paused: false, settles: false, speed: 1, tone: 'primary'},
  thinking: {orb: 'working', paused: false, settles: false, speed: 1, tone: 'primary'},
  'tool-call': {orb: 'searching', paused: false, settles: false, speed: 1, tone: 'primary'},
  'tool-result': {orb: 'connecting', paused: false, settles: false, speed: 1, tone: 'primary'},
  'waiting-approval': {orb: 'shaping', paused: false, settles: true, speed: 0.8, tone: 'attention'},
};

const TONE_TOKENS: Record<AiOrbTone, readonly string[]> = {
  attention: ['--color-warning', '--color-chart-5', '--chart-5'],
  critical: ['--color-error', '--color-destructive', '--destructive'],
  muted: ['--color-text-secondary', '--color-muted-foreground', '--muted-foreground'],
  primary: ['--color-accent', '--color-primary', '--primary'],
};

export const AI_ORB_LABELS: Record<AiOrbState, string> = {
  done: 'A Olivia terminou de responder',
  error: 'A Olivia encontrou um erro',
  idle: 'A Olivia está pronta',
  listening: 'A Olivia está ouvindo',
  reasoning: 'A Olivia está raciocinando',
  streaming: 'A Olivia está escrevendo a resposta',
  thinking: 'A Olivia está pensando',
  'tool-call': 'A Olivia está consultando os registros',
  'tool-result': 'A Olivia está lendo os resultados',
  'waiting-approval': 'A Olivia aguarda a sua resposta',
};

export type AgentActivity = 'reasoning' | 'tool-call' | 'tool-result' | 'text' | 'question';
const LIVE_STATE: Record<AgentActivity, AiOrbState> = {
  question: 'waiting-approval', reasoning: 'reasoning', text: 'streaming', 'tool-call': 'tool-call', 'tool-result': 'tool-result',
};

/** Estado do orbe a partir do status do chat e da última atividade. `hasDraft` faz o orbe "ouvir" enquanto a pessoa digita. */
export function orbStateFor({status, activity, hasDraft = false, hasAnswered = false}: {
  status: 'ready' | 'submitted' | 'streaming' | 'error'; activity?: AgentActivity; hasDraft?: boolean; hasAnswered?: boolean;
}): AiOrbState {
  if (status === 'error') return 'error';
  if (status === 'submitted') return 'thinking';
  if (status === 'streaming') return activity ? LIVE_STATE[activity] : 'thinking';
  if (activity === 'question') return 'waiting-approval';
  if (hasDraft) return 'listening';
  return hasAnswered ? 'done' : 'idle';
}

/* ---- cor do tema → hex para o canvas ---- */
function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {attributeFilter: ['class', 'style', 'data-theme'], attributes: true});
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener('change', onChange);
  return () => { observer.disconnect(); scheme.removeEventListener('change', onChange); };
}

let painter: CanvasRenderingContext2D | null | undefined;
function resolveTokens(tokens: readonly string[], host: HTMLElement): string | undefined {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = tokens.reduceRight((fallback, token) => `var(${token}, ${fallback})`, 'transparent');
  host.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  if (painter === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = 1; canvas.height = 1;
    painter = canvas.getContext('2d', {willReadFrequently: true});
  }
  if (!(painter && computed)) return;
  painter.clearRect(0, 0, 1, 1);
  painter.fillStyle = 'transparent';
  painter.fillStyle = computed;
  painter.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = painter.getImageData(0, 0, 1, 1).data;
  if (!a) return;
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function useOrbColor(host: RefObject<HTMLElement | null>, tone: AiOrbTone, override?: string): string | undefined {
  const [color, setColor] = useState<string | undefined>(undefined);
  const read = useCallback(() => {
    if (host.current) setColor(resolveTokens(override ? [override] : TONE_TOKENS[tone], host.current));
  }, [host, override, tone]);
  useEffect(() => { read(); return subscribeTheme(read); }, [read]);
  return color;
}

const noop = () => () => undefined;

const SIZE = {lg: {dot: 1, px: 64}, md: {dot: 1.15, px: 32}, sm: {dot: 1.3, px: 20}} as const;

export type AiOrbProps = Omit<ComponentProps<'span'>, 'aria-hidden' | 'aria-label' | 'children' | 'role'> & {
  state: AiOrbState;
  /** `sm` 20 px (ao lado do texto), `md` 32 px, `lg` 64 px. */
  size?: keyof typeof SIZE;
  label?: string;
  decorative?: boolean;
  /** Variável do tema que substitui a cor do estado, ex.: `--olivia-limao`. */
  colorToken?: string;
  /** Quanto tempo um estado de repouso se move antes de parar (ms). Padrão 5000. */
  settleMs?: number;
};

function useSettled(state: AiOrbState, settles: boolean, settleMs: number) {
  const [settledState, setSettledState] = useState<AiOrbState | null>(null);
  useEffect(() => {
    setSettledState(null);
    if (!settles) return;
    const timer = setTimeout(() => setSettledState(state), settleMs);
    return () => clearTimeout(timer);
  }, [settleMs, settles, state]);
  return settles && settledState === state;
}

/** Repouso para de se mover após alguns segundos (WCAG 2.2.2); `prefers-reduced-motion` recebe um quadro parado. */
export function AiOrb({state, size = 'lg', label, decorative = false, colorToken, settleMs = 5000, className, style, ...rest}: AiOrbProps) {
  const visual = VISUALS[state];
  const reduced = useReducedMotion() ?? false;
  const settled = useSettled(state, visual.settles, settleMs);
  const host = useRef<HTMLSpanElement>(null);
  const color = useOrbColor(host, visual.tone, colorToken);
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const preset = SIZE[size];
  const a11y = decorative ? {'aria-hidden': true} : {'aria-label': label ?? AI_ORB_LABELS[state], role: 'img'};

  return (
    <span {...rest} {...a11y} className={cn('olivia-orb', className)}
      style={{position: 'relative', display: 'inline-block', flexShrink: 0, width: preset.px, height: preset.px, ...style}}
      data-orb={visual.orb} data-slot="ai-orb" data-state={state} ref={host}>
      {mounted ? (
        <AnimatePresence initial={false}>
          <motion.span animate={{opacity: 1}} style={{position: 'absolute', inset: 0}} exit={{opacity: 0}} initial={{opacity: 0}}
            key={`${visual.orb}-${visual.tone}`} transition={reduced ? {duration: 0} : {duration: 0.2}}>
            <ThinkingOrb aria-hidden color={color} dotSize={preset.dot} paused={visual.paused || reduced || settled}
              size={preset.px} speed={visual.speed} state={visual.orb} />
          </motion.span>
        </AnimatePresence>
      ) : null}
    </span>
  );
}

export default AiOrb;
