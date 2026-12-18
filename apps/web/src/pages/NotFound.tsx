import { Link } from "react-router-dom";
import { State } from "../components/ui";
import { UiArtImg } from "../components/kit";
import "./claim.css";

/** Any address Juno does not have. Same frame as the claim page's "No gift here". */
export default function NotFound() {
  return (
    <main className="claim">
      <div className="claim-card">
        <State media={<UiArtImg name="lost-compass" size={132} />} title="Nothing here" body="This page does not exist. The moments do.">
          <Link className="btn btn-lime" to="/app">Go to the feed</Link>
        </State>
      </div>
    </main>
  );
}
