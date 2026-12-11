// zod, set up once for the whole app. "jitless" stops it probing whether eval is allowed, which the
// Content-Security-Policy forbids (the browser would report a violation, even though zod copes).
import { z } from "zod";

z.config({ jitless: true });

export { z };
