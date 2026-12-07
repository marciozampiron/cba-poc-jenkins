import { describe, expect, it } from 'vitest';
import { APP_DESCRIPTION, APP_NAME } from './config.js';

describe('config', () => {
  it('recebe nome e descricao do template', () => {
    expect(APP_NAME).toMatch(/^[a-z][a-z0-9-]+$/);
    expect(APP_DESCRIPTION.length).toBeGreaterThan(0);
  });
});
