import React from 'react';
import InteractionStandalone from '@components/pet/interactions/standalone';
import BreedPanel from '@components/pet/interactions/panels/breed';

/** Top-level `/breed` page — breed panel (standalone UI). */
const BreedPage: React.FC = () => (
    <InteractionStandalone action="breed">
        <BreedPanel />
    </InteractionStandalone>
);

export default BreedPage;
