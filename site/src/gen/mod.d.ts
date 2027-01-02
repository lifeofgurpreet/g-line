import type { Mod } from '../engine'
import type { Fragment, h } from '../screen'
/** The mod, bundled by ../../mod.ts: give it the JSX functions, and each call is a fresh copy. */
export const mod: (make: typeof h, fragment: typeof Fragment) => Mod
