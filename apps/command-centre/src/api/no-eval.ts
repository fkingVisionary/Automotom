import { z } from "zod";

// Zod can compile a schema into a function with `new Function`, and it finds
// out whether it may by trying, when a schema is created. The page's
// Content-Security-Policy forbids that (no 'unsafe-eval', and Trusted Types),
// and even the caught attempt is reported as a violation. This switches the
// compiler off.
//
// It has to happen before any schema exists, and @ecosystem/contracts creates
// its schemas when it is first imported. So main.tsx imports this module
// before everything else, and it must stay the first import there. The
// end-to-end tests fail on any policy violation, which is what catches a
// mistake here.
z.config({ jitless: true });
