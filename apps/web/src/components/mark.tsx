/** The leaping frog, in the colour of the text around it. */
export const Mark = ({ size = 40 }: { size?: number }) => <span className="mark" style={{ width: size, height: size }} aria-hidden="true" />;
/** The mark on its violet tile, with the name when there is room for it. */
export function Brand({ size = 44, name = true }: { size?: number; name?: boolean }) {
  return <span className="brand"><i style={{ width: size, height: size }}><Mark size={size * 0.74} /></i>{name && <b>Zinuk</b>}</span>;
}
