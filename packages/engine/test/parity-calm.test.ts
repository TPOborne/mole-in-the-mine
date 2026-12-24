import { it } from 'vitest';
import { checkParity } from './parity';

it('plays random calm games exactly like index.html', () => checkParity('calm'), 30_000);
