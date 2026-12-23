import { Link } from "react-router-dom";
import { Brand } from "../components/mark";

/** Any address Zinuk does not have: one line, one button. */
export default function NotFound() {
  return <Lost title="Nothing here." to="/app" label="Go home" />;
}

export function Lost({ title, to, label }: { title: string; to: string; label: string }) {
  return (
    <main className="lost">
      <Link to="/" className="lost-logo" aria-label="Zinuk home page"><Brand /></Link>
      <section className="scene scene-lilac scene-tall">
        <img className="scene-obj" src="/pond/frog-sorry.webp" alt="" aria-hidden="true" />
        <div>
          <h1>{title}</h1>
          <Link className="btn btn-ink btn-huge" to={to}><span className="lime">{label}</span></Link>
        </div>
      </section>
    </main>
  );
}
