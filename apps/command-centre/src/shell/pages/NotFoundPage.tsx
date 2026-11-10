import { PageHeading } from "../../ui/PageHeading.js";
import { ROUTE_FRAGMENTS } from "../router.js";

/** Shown for an address that names no page of the command centre. */
export function NotFoundPage() {
  return (
    <>
      <PageHeading>Page not found</PageHeading>
      <p>The command centre has no page at this address.</p>
      <p>
        <a href={ROUTE_FRAGMENTS.overview}>Go to the overview</a>
      </p>
    </>
  );
}
