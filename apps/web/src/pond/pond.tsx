/**
 * The pond on a page: the picture (3D, or drawn), the numbers that stand on it
 * as real text, and the bud you can take hold of. Everything per frame goes
 * through refs; React only hears about events.
 */
import { Component, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useReducedMotion } from "motion/react";
import { price as fmt, pricesApart } from "../lib/format";
import { useTheme } from "../lib/theme";
import { cameraFor, FRONT, headOf, heightAt, inSight, PondEngine, project, type Bud, type BudView, type PondEvent, type PondView } from "./engine";
import { drawFlat, loadArt, type Art } from "./flat";
import { FROG, loadFirst, loadFrog, type Pictures } from "./poses";
import { heightOf, nudge, priceAt, standClear, ticksFor, type Box } from "./rules";
import { buzz, sound } from "./sound";
import { tooLate } from "./view";
import "./pond.css";

const Scene = lazy(() => import("./scene"));

export interface PondHandle {
  press: () => void;
  letGo: () => void;
  /** Runs the opening again. */
  play: () => void;
  /** Opens your bud again, after a refusal. */
  reset: () => void;
  progress: () => number;
}
export interface PondProps {
  view: PondView;
  /** The bid being drawn. Changing it moves your bud. */
  draft?: { price: bigint; amount: number };
  /** Given, your bud can be dragged and moved with the arrow keys. */
  onPrice?: (price: bigint) => void;
  onEvent?: (e: PondEvent) => void;
  /** Pixels covered by what floats over the pond, above and below. */
  top?: number;
  bottom?: number;
  /** Of `top`, what no number may stand under: the bar itself. A pond with a bar sinks when its controls grow, so its flowers stay in view between the two. */
  bar?: number;
  /** What hangs under the bar at the left edge: how far it reaches to the right and down. */
  corner?: readonly [number, number];
  /** What the picture says, in words. */
  label: string;
  /** Sounds for what happens in the pond. */
  loud?: boolean;
  handle?: Ref<PondHandle>;
  children?: ReactNode;
}

/** Can this machine draw it at all, and is it worth trying? */
function can3d() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if ((nav.deviceMemory ?? 8) <= 2 || nav.hardwareConcurrency <= 2 || nav.connection?.saveData) return false;
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}
class Net extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn("The 3D pond could not start; the drawn one stays.", e);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const NO_DRAFT = { price: 0n, amount: 60 };
/** The controls stand in the middle of the picture, this far to each side, and end this much below what they ask to be kept clear. */
const DOCK = { half: 280, gap: 16 };

export function Pond({ view, draft = NO_DRAFT, onPrice, onEvent, top = 56, bottom = 40, bar = 0, corner, label, loud = false, handle, children }: PondProps) {
  const theme = useTheme();
  const still = !!useReducedMotion();
  const box = useRef<HTMLDivElement>(null), flat = useRef<HTMLCanvasElement>(null), grip = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null), low = useRef<HTMLDivElement>(null), shore = useRef<HTMLElement>(null);
  const tags = useRef(new Map<string, HTMLDivElement>()), marks = useRef(new Map<number, HTMLElement>());
  const engine = useMemo(() => new PondEngine(view, { ...draft }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<"flat" | "loading" | "3d">("flat");
  const [awake, setAwake] = useState(true);
  const [sized, setSized] = useState(false);
  const dirty = useRef(true);
  const owner = useRef<"flat" | "3d">("flat");
  const art = useRef<Art>({}), frog = useRef<Pictures>({}), aside = useRef(0);
  engine.still = still;
  dirty.current = true;
  const below = useRef(bottom);
  below.current = bottom;
  const mark = useRef(corner);
  mark.current = corner;

  const event = useRef(onEvent);
  event.current = onEvent;
  engine.on = (e) => {
    if (loud) {
      if (e === "closed") (sound.closed(), buzz(18));
      else if (e === "arrive") sound.arrive();
      else if (e === "open") (sound.open(), buzz(12));
      else if (e === "rise") sound.rise();
      else if (e === "stop") (sound.stop(), buzz(30));
      else if (e === "win") (sound.win(), buzz([20, 40, 20]));
      else if (e === "leap") sound.leap();
      else if (e === "land") (sound.land(), buzz(24));
    }
    event.current?.(e);
  };

  useEffect(() => engine.show(view), [engine, view]);
  engine.draft.price = draft.price;
  engine.draft.amount = draft.amount;

  /** One frame: the engine, then every number that stands on the picture. */
  const drive = useCallback((dt: number) => {
    engine.step(dt);
    const { frame: f, camera: c } = engine;
    const put = (el: HTMLElement | null | undefined, x: number, y: number) => {
      if (el) el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    };
    /** Where a number that begins at `x` may stand at the highest. */
    const roof = (x: number) => (mark.current && x < mark.current[0] ? mark.current[1] : bar);
    // Numbers step aside while the frog passes in front of them, and where they would stand on its face. Yours stays there.
    const g = f.frog;
    const [fx, fy] = project(c, g.x, g.y + FROG * 0.42 * g.size, g.z);
    const flies = g.near > 0.05;
    const reach = flies ? FROG * 0.5 * g.size * c.u : f.beat ? FROG * 0.42 * g.size * c.u : 0;
    const others: Record<string, Box[]> = { 0: [], 1: [] };
    let yours: { el: HTMLElement; x: number; y: number; way: string } | null = null;
    for (const b of f.buds) {
      const el = tags.current.get(b.id);
      if (!el) continue;
      // A sealed bud's name hangs under the surface, a sleeper's numbers under its foot, the rest stand on the flower.
      const sleeps = b.asleep > 0.5;
      const hangs = !f.beat && !b.me;
      const [x, y] = hangs ? project(c, b.x, f.level, FRONT) : project(c, b.x, sleeps ? b.y : b.y + 0.1 + headOf(b.w) * (1.02 - 0.14 * b.open), 0);
      const way = hangs || sleeps ? "1" : "0", at = hangs ? y + 9 : sleeps ? y + 6 : y - 7;
      if (el.dataset.hang !== way) el.dataset.hang = way;
      const room = Math.round(b.w * c.u);
      const size = b.me ? "me" : room < 40 ? "none" : room < 58 ? "num" : "all";
      if (el.dataset.size !== size) el.dataset.size = size;
      const h = size === "all" ? 33 : 17, stands = way === "1" ? at : Math.max(at, roof(x - 24) + h);
      if (b.me) yours = { el, x, y: at, way };
      else put(el, x, stands);
      const hidden = reach > 0 && (flies || !b.me) && Math.abs(x - fx) < reach + 26 && Math.abs(y - 20 - fy) < reach * 0.8 + 18;
      // Under water a number goes when the controls would cut it off.
      const cut = bar > 0 && way === "1" && at + (b.me ? 30 : h) > c.h - below.current + DOCK.gap && Math.abs(x - c.w / 2) < DOCK.half + 20;
      // A number never stands in the sky without its flower.
      const show = (!f.beat || f.beat.stand > (b.me ? 0.55 : 0.93)) && !hidden && !cut && inSight(c, b.x, b.y + headOf(b.w) * 0.5, 0) ? "1" : "0";
      if (el.dataset.show !== show) el.dataset.show = show;
      if (!b.me && f.beat && size !== "none") {
        const w = Math.max(...[...el.children].map((c) => (c as HTMLElement).offsetWidth));
        others[way]!.push({ x: x - w / 2, y: way === "1" ? at : stands - h, w, h });
      }
      if (b.me && grip.current) {
        put(grip.current, x, project(c, b.x, b.y + headOf(b.w) * 0.5, 0)[1]);
      }
    }
    // Two bids can stand at nearly the same height. Your price then moves out until it stands clear of the others.
    if (yours) {
      const { offsetWidth: w = 0, offsetHeight: h = 0 } = (yours.el.firstElementChild as HTMLElement | null) ?? {};
      const down = yours.way === "1", y = down ? yours.y : yours.y - h;
      const want = f.beat ? standClear({ x: yours.x - w / 2, y, w, h }, others[yours.way]!, down ? 1 : -1) - y : 0;
      aside.current = still ? want : aside.current + (want - aside.current) * Math.min(1, dt * 9);
      put(yours.el, yours.x, down ? yours.y + aside.current : Math.max(yours.y + aside.current, roof(yours.x - w / 2) + h));
    }
    const [, edge] = project(c, 0, f.level, FRONT);
    put(line.current, 0, edge);
    if (line.current && line.current.dataset.on !== String(f.line)) line.current.dataset.on = String(f.line);
    put(low.current, 0, edge);
    // The far bank rests where the water ends, and rises with it.
    put(shore.current, 0, project(c, 0, f.level, -17)[1] + 14);
    marks.current.forEach((el, v) => put(el, 0, project(c, 0, heightOf(v, f.scale), FRONT)[1]));
  }, [engine, bar]);

  // the size of the picture
  useEffect(() => {
    const el = box.current!;
    const fit = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const size = { w: r.width, h: r.height, top, bottom, sinks: bar > 0 }, ends = cameraFor(size);
      engine.resize(size);
      el.dataset.narrow = String(r.width < 760);
      // The moon hangs over the launch pad, so the frog leaps across it.
      el.style.setProperty("--moon", `${(r.width / 2 + ends.home * ends.u * 0.94).toFixed(0)}px`);
      el.style.setProperty("--moon-top", `${Math.round(top * 0.62)}px`);
      dirty.current = true;
      setSized(true);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => setAwake(e!.isIntersecting), { rootMargin: "80px" });
    io.observe(el);
    return () => (ro.disconnect(), io.disconnect());
  }, [engine, top, bottom, bar]);

  // the drawn pond, until the 3D one has shown itself
  useEffect(() => {
    if (mode === "3d" || !awake) return;
    let id = 0, last = performance.now();
    const frame = (t: number) => {
      id = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      if (still && !dirty.current && !engine.pressed && engine.holding.p === 0) return;
      dirty.current = false;
      if (owner.current === "flat") drive(dt);
      if (flat.current) drawFlat(flat.current, engine, theme, art.current, frog.current);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [mode, awake, still, theme, engine, drive, sized]);

  useEffect(() => {
    const show = (p: Pictures) => ((frog.current = p), (dirty.current = true));
    void loadFirst().then(show);
    loadFrog().then(show, (e: unknown) => console.warn("A picture of the frog is missing.", e));
  }, []);

  // 3D comes after the first paint, and never for people who asked for no motion
  const stay = useCallback(() => {
    owner.current = "flat";
    setMode("flat");
    art.current = loadArt(() => (dirty.current = true));
  }, []);
  useEffect(() => {
    if (still || !can3d()) return stay();
    const go = () => setMode((m) => (m === "flat" ? "loading" : m));
    const id = window.requestIdleCallback ? window.requestIdleCallback(go, { timeout: 900 }) : window.setTimeout(go, 250);
    return () => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, [still, stay]);
  // On a slow machine the 3D one takes a while, and the drawn one deserves its pictures for that long.
  useEffect(() => {
    if (mode !== "loading") return;
    const id = setTimeout(() => (art.current = loadArt(() => (dirty.current = true))), 1500);
    return () => clearTimeout(id);
  }, [mode]);
  const ready = useCallback(() => {
    owner.current = "3d";
    setMode("3d");
  }, []);
  const drive3d = useCallback((dt: number) => owner.current === "3d" && drive(dt), [drive]);

  const letGo = () => {
    if (engine.pressed && !engine.holding.done && engine.holding.p > 0.02 && loud) sound.letGo();
    engine.pressed = false;
    dirty.current = true;
  };
  useImperativeHandle(handle, () => ({
    press: () => {
      if (engine.holding.done) return;
      engine.pressed = true;
      if (loud) (sound.closing(), buzz(8));
    },
    letGo,
    play: () => (engine.play(), (dirty.current = true)),
    reset: () => (engine.release(), (dirty.current = true)),
    progress: () => (engine.holding.done ? 1 : engine.holding.p),
  }));

  // taking hold of your bud
  const mine = view.buds.find((b) => b.me);
  const free = !!onPrice && mine?.state === "draft";
  const from = useRef<{ dy: number } | null>(null);
  const move = (next: bigint) => {
    if (!onPrice || next === engine.draft.price) return;
    engine.draft.price = next;
    if (loud) sound.notch(heightOf(next, engine.frame.scale) / 6.4);
    buzz(4);
    onPrice(next);
  };
  const toPrice = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return heightAt(engine.camera, e.clientY - r.top - from.current!.dy);
  };

  /** On a phone the lowest price shows only while you pull. */
  const pull = (on: boolean) => {
    if (low.current) low.current.dataset.pull = String(on);
  };

  const ticks = ticksFor(engine.frame.scale);
  const sold = view.settled && view.ladder.sold > 0;
  const shown = pricesApart([view.ladder.price, ...view.ladder.rows.map((r) => r.maxPrice)]);
  return (
    <div className="pond" ref={box} data-mode={mode} data-theme-look={theme}>
      <div className="pond-sky" aria-hidden="true"><i className="pond-moon" /><i className="pond-shore" ref={shore} /></div>
      <canvas ref={flat} className="pond-flat" hidden={mode === "3d"} aria-hidden="true" />
      {mode !== "flat" && sized && (
        <Net onFail={stay}>
          <Suspense fallback={null}>
            <div className={`pond-gl${mode === "3d" ? " on" : ""}`}><Scene engine={engine} drive={drive3d} theme={theme} awake={awake} onReady={ready} onLost={stay} /></div>
          </Suspense>
        </Net>
      )}
      <p className="sr-only" role="img" aria-label={label} />

      <div className="pond-over" aria-hidden="true" data-lit={view.settled}>
        {ticks.map((v) => <span key={v} className="pond-tick mono" ref={(el) => void (el ? marks.current.set(v, el) : marks.current.delete(v))}><i />{fmt(BigInt(v))}</span>)}
        {!view.settled && <div className="pond-low" ref={low} data-pull="false"><span className="mono">{fmt(view.base)}</span> lowest</div>}
        <div className="pond-line" ref={line} data-on="false">{sold && <span><b className="mono">{shown(view.ladder.price)}</b> USDC each</span>}</div>
        {view.buds.map((b) => (
          <div key={b.id} className={`pond-tag${b.me ? " me" : ""}`} data-state={b.state} ref={(el) => void (el ? tags.current.set(b.id, el) : tags.current.delete(b.id))}>
            <Tag b={b} view={view} draft={draft} shown={shown} />
          </div>
        ))}
      </div>
      {free && (
        <div
          ref={grip}
          className="pond-grip"
          role="slider"
          tabIndex={0}
          aria-label="Your top price"
          aria-orientation="vertical"
          aria-valuemin={Number(view.base) / 1e7}
          aria-valuemax={Number(engine.frame.scale.top) / 1e7}
          aria-valuenow={Number(draft.price) / 1e7}
          aria-valuetext={`${fmt(draft.price)} USDC a coin`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const r = box.current!.getBoundingClientRect();
            const foot = project(engine.camera, 0, heightOf(engine.draft.price, engine.frame.scale), 0)[1];
            from.current = { dy: e.clientY - r.top - foot };
            pull(true);
            if (loud) sound.press();
            buzz(6);
          }}
          onPointerMove={(e) => from.current && move(priceAt(toPrice(e), engine.frame.scale, view.base))}
          onPointerUp={() => ((from.current = null), pull(false))}
          onPointerCancel={() => ((from.current = null), pull(false))}
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && pull(true)}
          onBlur={() => pull(false)}
          onKeyDown={(e) => {
            const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
            if (by) (e.preventDefault(), move(nudge(engine.draft.price, by, view.base)));
            else if (e.key === "Home") (e.preventDefault(), move(view.base));
          }}
        />
      )}
      {children}
    </div>
  );
}

function Tag({ b, view, draft, shown }: { b: BudView; view: PondView; draft: { price: bigint; amount: number }; shown: (units: bigint) => string }) {
  if (view.settled) {
    const row = view.ladder.rows.find((r) => r.bidder === b.id);
    return <>{row ? <b className="mono">{shown(row.maxPrice)}{tooLate(row, view.ladder) && <small>later</small>}</b> : null}<span>{b.name}</span></>;
  }
  if (b.me) return <b className="mono">{b.state === "draft" && <svg width="10" height="18" viewBox="0 0 10 18" aria-hidden="true"><path d="M1.5 6 5 2l3.5 4M1.5 12 5 16l3.5-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}{fmt(b.state === "draft" ? draft.price : (b.price ?? 0n))}<small>USDC</small></b>;
  return <span>{b.name}</span>;
}

/** Hold it to close your bud; letting go early sends nothing. Enter and Space hold too. */
export function HoldButton({ pond, disabled, children, onDirect }: { pond: React.RefObject<PondHandle | null>; disabled?: boolean; children: ReactNode; /** For tools that click without a press. */ onDirect: () => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [hint, setHint] = useState(false);
  const raf = useRef(0), key = useRef(false), at = useRef(0);
  const paint = () => {
    const p = pond.current?.progress() ?? 0;
    btn.current?.style.setProperty("--p", p.toFixed(3));
    raf.current = p > 0 || at.current ? requestAnimationFrame(paint) : 0;
  };
  const down = () => {
    if (disabled || at.current) return;
    at.current = performance.now();
    setHint(false);
    pond.current?.press();
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(paint);
  };
  const up = () => {
    if (!at.current) return;
    at.current = 0;
    if ((pond.current?.progress() ?? 0) < 1) setHint(true);
    pond.current?.letGo();
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), 1600);
    return () => clearTimeout(t);
  }, [hint]);
  useEffect(() => {
    if (disabled) at.current = 0;
  }, [disabled]);
  return (
    <button
      ref={btn}
      type="button"
      className="btn btn-lime btn-block btn-huge hold"
      disabled={disabled}
      onPointerDown={(e) => e.button === 0 && down()}
      onPointerUp={up}
      onPointerLeave={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        key.current = true;
        if (!e.repeat) down();
      }}
      onKeyUp={(e) => {
        if (e.key === "Enter" || e.key === " ") (e.preventDefault(), up());
      }}
      onBlur={up}
      onClick={(e) => {
        // A screen reader's click carries no press before it.
        if (e.detail === 0 && !key.current) onDirect();
        key.current = false;
      }}
    >
      <i aria-hidden="true" />
      <span>{hint ? "Keep holding" : children}</span>
    </button>
  );
}
export type { Bud, BudView, PondEvent, PondView };
