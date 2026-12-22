import { Link } from "react-router-dom";
import { I, Icon } from "./ui";

export function ShareButton({ id }: { id: string }) {
  return <Link to={`/share/${id}`} className="chip chip-tall"><Icon d={I.send} size={15} /> Share card</Link>;
}
