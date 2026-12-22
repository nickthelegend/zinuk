import { theme } from "../theme";

const c = theme.colors;

/** The torn edge between ink and paper. Fixed points, so it never shifts between renders. */
const TEAR_EDGE =
  "polygon(0.00% 20%, 1.11% 47%, 2.22% 11%, 3.33% 64%, 4.44% 19%, 5.56% 16%, 6.67% 41%, 7.78% 37%, 8.89% 47%, 10.00% 19%, 11.11% 71%, 12.22% 44%, 13.33% 26%, 14.44% 30%, 15.56% 68%, 16.67% 26%, 17.78% 15%, 18.89% 38%, 20.00% 72%, 21.11% 18%, 22.22% 51%, 23.33% 61%, 24.44% 23%, 25.56% 69%, 26.67% 64%, 27.78% 56%, 28.89% 55%, 30.00% 73%, 31.11% 73%, 32.22% 70%, 33.33% 55%, 34.44% 26%, 35.56% 40%, 36.67% 4%, 37.78% 27%, 38.89% 40%, 40.00% 39%, 41.11% 24%, 42.22% 20%, 43.33% 38%, 44.44% 28%, 45.56% 68%, 46.67% 66%, 47.78% 28%, 48.89% 48%, 50.00% 74%, 51.11% 20%, 52.22% 59%, 53.33% 55%, 54.44% 36%, 55.56% 42%, 56.67% 72%, 57.78% 37%, 58.89% 38%, 60.00% 78%, 61.11% 42%, 62.22% 67%, 63.33% 6%, 64.44% 50%, 65.56% 55%, 66.67% 75%, 67.78% 29%, 68.89% 77%, 70.00% 54%, 71.11% 23%, 72.22% 31%, 73.33% 72%, 74.44% 27%, 75.56% 36%, 76.67% 28%, 77.78% 59%, 78.89% 76%, 80.00% 3%, 81.11% 20%, 82.22% 30%, 83.33% 35%, 84.44% 60%, 85.56% 57%, 86.67% 71%, 87.78% 52%, 88.89% 61%, 90.00% 25%, 91.11% 5%, 92.22% 70%, 93.33% 41%, 94.44% 70%, 95.56% 41%, 96.67% 20%, 97.78% 19%, 98.89% 25%, 100.00% 67%, 100% 100%, 0% 100%)";

/**
 * The landing's styles, scoped under `.jl` so nothing leaks into the app's
 * screens. Juno's own palette from `theme`: ink stage, sage paper, one lime.
 */
export const LANDING_CSS = `
.jl {
  --ink: ${c.ink}; --ink2: ${c.inkSoft}; --on-ink: ${c.onInk}; --on-ink-mute: rgba(243,247,238,.72); --ink-line: rgba(243,247,238,.12);
  --sage: ${c.bg}; --surface: ${c.surface}; --text: ${c.text}; --muted: ${c.muted}; --line2: ${c.lineStrong};
  --lime: ${c.lime}; --lime-press: ${c.limePress}; --pos: ${c.pos};
  --sans: "Urbanist", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  --ease: cubic-bezier(.22, 1, .36, 1);
  --gut: clamp(16px, 4vw, 48px);
  flex: 1; min-height: 0; height: 100%; width: 100%;
  overflow-y: auto; overflow-x: hidden;
  background: var(--ink); color: var(--on-ink);
  font-family: var(--sans); font-size: 16px; line-height: 1.5;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
.jl *, .jl *::before, .jl *::after { box-sizing: border-box; }
.jl h1, .jl h2, .jl p, .jl ul, .jl dl, .jl dd { margin: 0; padding: 0; }
.jl ul { list-style: none; }
.jl :where(a) { color: inherit; }
.jl img { display: block; max-width: 100%; }
.jl-wrap { max-width: 1200px; margin: 0 auto; padding: 0 var(--gut); }
.jl-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* nav */
.jl-nav { position: relative; z-index: 20; height: 88px; margin-bottom: -88px; display: flex; align-items: center; justify-content: space-between; padding: 0 var(--gut); }
.jl-brand { display: inline-flex; align-items: center; gap: 8px; color: var(--on-ink); text-decoration: none; min-height: 44px; }
.jl-brand span { font-weight: 800; font-size: 28px; letter-spacing: -.05em; line-height: 1; padding-bottom: 3px; }
.jl-pill { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 22px; border-radius: 999px; text-decoration: none; font-weight: 700; font-size: 16px; letter-spacing: -.01em; transition: transform .25s var(--ease), background-color .2s var(--ease); }
.jl-pill:active { transform: scale(.98); }
.jl-pill-white { background: var(--on-ink); color: var(--ink); }
.jl-pill-lime { background: var(--lime); color: var(--ink); }
.jl-pill-lime:hover { background: var(--lime-press); }
.jl-pill-xl { min-height: 60px; padding: 0 36px; font-size: 18px; }

/* hero: the words, and three objects big enough to read as objects */
.jl-hero { position: relative; min-height: max(680px, min(100svh, 940px)); display: grid; place-items: center; padding: 104px var(--gut) 96px; isolation: isolate; overflow: hidden; background: var(--ink); }
.jl-hero::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 14px; background: var(--sage); clip-path: ${TEAR_EDGE}; z-index: 3; }
.jl-stickers { position: absolute; inset: 0; z-index: 2; pointer-events: none; }
.jl .jl-st { position: absolute; display: block; height: auto; max-width: none; }
.st-post { width: clamp(220px, 27vw, 410px); left: 4%; top: 13%; rotate: -8deg; }
.st-heart { width: clamp(200px, 24vw, 370px); right: 4%; top: 11%; rotate: 7deg; }
.st-env { width: clamp(190px, 22vw, 340px); right: 13%; bottom: 6%; rotate: -6deg; }
.jl-hero-copy { position: relative; z-index: 4; display: grid; justify-items: center; text-align: center; gap: 30px; }
.jl-hero h1 { font-weight: 800; font-size: clamp(56px, 10vw, 156px); line-height: .9; letter-spacing: -.058em; color: var(--on-ink); padding-bottom: .04em; text-wrap: balance; }
.jl-dot { color: var(--lime); }
.jl-sub { display: inline-flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 600; color: var(--on-ink-mute); }
.jl-pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--lime); }
.jl-pulse.is-off { background: ${c.neg}; }

@media (prefers-reduced-motion: no-preference) {
  .jl-st { animation: jl-settle .7s var(--ease) both; }
  .st-heart { animation-delay: .06s; } .st-env { animation-delay: .12s; }
  .jl-hero-copy { animation: jl-rise .6s var(--ease) both; }
  .jl-chip { transition: transform .3s var(--ease); }
}
@keyframes jl-settle { from { opacity: 0; translate: 0 22px; scale: .94; } }
@keyframes jl-rise { from { opacity: 0; translate: 0 16px; } }

/* live strip */
.jl-live { padding: 72px 0 0; background: var(--sage); color: var(--text); }
.jl-stats { display: grid; grid-template-columns: repeat(3, 1fr); }
.jl-stats > div { display: grid; gap: 4px; padding: 0 0 44px 28px; border-left: 1px solid var(--line2); }
.jl-stats > div:first-child { padding-left: 0; border-left: 0; }
.jl-stats dt { font-size: 16px; font-weight: 600; color: var(--muted); }
.jl-stats dd { font-weight: 800; font-size: clamp(44px, 6.4vw, 92px); line-height: .95; letter-spacing: -.05em; font-variant-numeric: tabular-nums; color: var(--text); white-space: nowrap; }
.jl-tape-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; padding-bottom: 96px !important; }
.jl-chip { position: relative; display: block; aspect-ratio: 4 / 5; border-radius: 30px; overflow: hidden; background: var(--surface); color: var(--on-ink); text-decoration: none; }
.jl-chip:hover { transform: translateY(-4px); }
.jl-chip img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.jl-chip-foot { position: absolute; inset: auto 0 0; display: grid; gap: 2px; padding: 56px 18px 16px; background: linear-gradient(transparent, rgba(7,8,10,.84)); font-weight: 600; font-size: 15px; font-variant-numeric: tabular-nums; }
.jl-chip-foot b { font-weight: 800; font-size: 20px; letter-spacing: -.02em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.jl-skel { background: rgba(255,255,255,.6); }
.jl-err { display: flex; align-items: center; gap: 16px; margin-bottom: 72px !important; padding: 18px 20px !important; border-radius: 22px; background: ${c.negSoft}; color: ${c.neg}; font-weight: 600; overflow-wrap: anywhere; }
.jl-obj { flex: none; width: 64px; height: 64px; object-fit: contain; }

/* end + footer */
.jl-end { background: var(--ink); padding: 120px 0 40px; position: relative; }
.jl-end::before { content: ""; position: absolute; left: 0; right: 0; top: -1px; height: 14px; background: var(--sage); clip-path: ${TEAR_EDGE}; rotate: 180deg; }
.jl-end-in { display: grid; justify-items: center; text-align: center; gap: 34px; }
.jl-end h2 { font-weight: 800; line-height: .96; letter-spacing: -.05em; font-size: clamp(44px, 7vw, 104px); }
.jl-foot { background: var(--ink); color: var(--on-ink-mute); overflow: hidden; padding-top: 72px; }
.jl-foot-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 28px; padding-bottom: 24px; border-bottom: 1px solid var(--ink-line); }
.jl-foot-link { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-size: 16px; font-weight: 600; text-decoration: none; color: var(--on-ink); }
.jl-foot-link:hover { text-decoration: underline; text-underline-offset: 3px; }
.jl-word { font-weight: 900; font-size: clamp(120px, 31vw, 460px); line-height: .74; letter-spacing: -.07em; color: var(--ink2); text-align: center; margin-top: 24px !important; translate: 0 .08em; user-select: none; }

.jl a:focus-visible { outline: 3px solid ${c.focus}; outline-offset: 3px; border-radius: 12px; }
.jl-hero a:focus-visible, .jl-end a:focus-visible, .jl-foot a:focus-visible, .jl-nav a:focus-visible { outline-color: var(--lime); }

/* tablet */
@media (max-width: 1080px) { .jl-tape-row { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

/* phone: the words in the middle, one object above and two below */
@media (max-width: 640px) {
  .jl-nav { height: 72px; margin-bottom: -72px; }
  .jl-hero { min-height: min(100svh, 844px); padding: 96px 16px; }
  .jl-hero-copy { gap: 24px; }
  .jl-hero h1 { font-size: clamp(50px, 16vw, 68px); }
  .jl-pill-xl { min-height: 56px; padding: 0 30px; font-size: 17px; }
  .st-post { width: 196px; left: calc(50% - 98px); top: 66px; }
  .st-heart { width: 172px; right: auto; left: -18px; top: auto; bottom: 26px; }
  .st-env { width: 176px; right: -16px; bottom: 30px; }
  .jl-live { padding-top: 48px; }
  .jl-stats { grid-template-columns: 1fr 1fr; }
  .jl-stats > div { padding: 0 0 24px 18px; }
  .jl-stats > div:nth-child(3) { grid-column: 1 / -1; padding: 20px 0 28px; border-left: 0; border-top: 1px solid var(--line2); }
  .jl-stats dd { font-size: 52px; }
  .jl-tape-row { gap: 10px; padding-bottom: 72px !important; }
  .jl-chip { border-radius: 22px; }
  .jl-chip-foot { padding: 44px 12px 12px; font-size: 14px; }
  .jl-chip-foot b { font-size: 16px; }
  .jl-end { padding-top: 96px; }
}
`;
