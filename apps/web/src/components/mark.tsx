/** The leaping frog, in the colour of the text around it. */
export const Mark = ({ size = 40 }: { size?: number }) => <span className="mark" style={{ width: size, height: size }} aria-hidden="true" />;
/** The name is the logo. The frog stands alone where there is no room for a word: the browser tab, an app icon. */
export const Brand = () => <b className="brand">Zinuk</b>;
