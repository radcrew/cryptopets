// Motion's drag and layout features, in a chunk of their own. The app loads only the light
// animation features (AppProviders); the tactics table loads these when it first appears, so
// no other page pays for them.
import { domMax } from 'motion/react';

export default domMax;
