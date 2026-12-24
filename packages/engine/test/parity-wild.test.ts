import { it } from 'vitest';
import { checkParity } from './parity';

it('plays random wild games exactly like index.html', () => checkParity('wild'), 30_000);
