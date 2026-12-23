import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Opener, sealedOf } from "../lib/sealed";
import { useWallet } from "../lib/wallet";

/** On every page: opens your sealed bids as soon as bidding is over, from the secrets this browser keeps. */
export function OpensBids() {
  const w = useWallet();
  const { pathname } = useLocation();
  const [note, setNote] = useState<string | null>(null);
  const opener = useRef<Opener>(null);
  opener.current ??= new Opener((what) => setNote(what === "open" ? "Your sealed bid is open." : "Your bid isn't open yet. Trying again."));
  useEffect(() => {
    if (!w.signer || !w.address) return;
    const look = () => void opener.current!.look(sealedOf(w.address!), w.signer!, pathname, Date.now() / 1000 - 8);
    look();
    const t = setInterval(look, 5000);
    return () => clearInterval(t);
  }, [w.signer, w.address, pathname]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(t);
  }, [note]);
  return <div className="quiet" role="status">{note && <span>{note}</span>}</div>;
}
