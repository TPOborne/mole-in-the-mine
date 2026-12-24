import { it } from 'vitest';
import { checkParity } from './parity';

it('plays random classic games exactly like index.html', () => checkParity('classic'), 30_000);
