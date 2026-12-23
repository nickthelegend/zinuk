import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { WalletProvider } from "./lib/wallet";
import { Quiet, TabBar, Spinner } from "./components/ui";
import { Rail } from "./components/kit";
import { OpensBids } from "./components/opener";
import "./components/kit.css";
import "./components/motion.css";
import { Landing } from "./pages/Landing";
import { MotionRoot, RouteFade } from "./components/motion";

const Launches = lazy(() => import("./pages/Launches"));
const Reels = lazy(() => import("./pages/Reels"));
const Post = lazy(() => import("./pages/Post"));
const Trade = lazy(() => import("./pages/Trade"));
const Coin = lazy(() => import("./pages/Coin"));
const Me = lazy(() => import("./pages/Me"));
const Send = lazy(() => import("./pages/Send"));
const Claim = lazy(() => import("./pages/Claim"));
const Kol = lazy(() => import("./pages/Kol"));
const Raise = lazy(() => import("./pages/Raise"));
const Share = lazy(() => import("./pages/Share"));
const NotFound = lazy(() => import("./pages/NotFound"));

function Shell() {
  const loc = useLocation();
  const inApp = loc.pathname.startsWith("/app");
  const dark = loc.pathname.startsWith("/app/reels");
  return (
    <div className={inApp ? `app has-rail${dark ? " is-reels" : ""}` : ""}>
      {inApp && <Rail />}
      <Suspense fallback={<div className="page"><Spinner label="Loading…" /></div>}>
        <RouteFade id={loc.pathname === "/app/launch" ? "/app" : loc.pathname}>
        <Routes location={loc}>
          <Route path="/" element={<Landing />} />
          <Route path="/app" element={<Launches />} />
          <Route path="/app/reels" element={<Reels />} />
          <Route path="/app/post" element={<Post />} />
          <Route path="/app/trade" element={<Trade />} />
          <Route path="/app/coin/:id" element={<Coin />} />
          <Route path="/app/me" element={<Me />} />
          <Route path="/app/send" element={<Send />} />
          <Route path="/app/kol" element={<Kol />} />
          <Route path="/app/launch" element={<Launches startups />} />
          <Route path="/app/launch/:id" element={<Raise />} />
          <Route path="/claim/:id" element={<Claim />} />
          <Route path="/share/:id" element={<Share />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </RouteFade>
      </Suspense>
      {inApp && <TabBar dark={dark} />}
      <Quiet />
      <OpensBids />
    </div>
  );
}

export function App() {
  return (
    <MotionRoot>
      <WalletProvider>
        <BrowserRouter>
          <Shell />
        </BrowserRouter>
      </WalletProvider>
    </MotionRoot>
  );
}
