import { BrandMark } from "./BrandMark.js";

/**
 * The product's mark and its name, set in two lines. It goes inside the
 * element that names the product, whose text stays "Ecosystem command centre".
 */
export function Brand() {
  return (
    <>
      <BrandMark />
      <span className="brand">
        <span className="brand__name">Ecosystem</span>{" "}
        <span className="brand__sub">command centre</span>
      </span>
    </>
  );
}
