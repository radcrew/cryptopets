// Motion's animation features, fetched once the app has started rather than with it
// (AppProviders). Until they arrive, `m` components render as plain elements and nothing
// animates; they arrive within moments of the first paint.
import { domAnimation } from 'motion/react';

export default domAnimation;
