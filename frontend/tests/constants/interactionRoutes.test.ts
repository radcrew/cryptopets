import { describe, expect, it } from 'vitest';
import {
    HOME_PATH,
    BREED_PATH,
    BATTLE_PATH,
} from '@constants/routes';

describe('interaction route constants', () => {
    it('HOME_PATH is /main', () => {
        expect(HOME_PATH).toBe('/main');
    });

    it('BREED_PATH and BATTLE_PATH are correct', () => {
        expect(BREED_PATH).toBe('/breed');
        expect(BATTLE_PATH).toBe('/battle');
    });
});
