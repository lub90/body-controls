import { beforeEach } from 'vitest';
import { setLanguage } from './helpers/texts';

// Unit tests run with the German texts by default (tests for other languages switch explicitly).
beforeEach(() => setLanguage('de'));
