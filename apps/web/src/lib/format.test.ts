import { describe, expect, it } from 'vitest';

import { formatTime, hiResCover } from './format';

describe('formatTime', () => {
  it.each([
    [0, '0:00'],
    [7.9, '0:07'],
    [75, '1:15'],
    [3725, '1:02:05'],
    [-3, '0:00'],
    [Number.NaN, '0:00'],
  ])('%s → %s', (input, expected) => expect(formatTime(input)).toBe(expected));
});

describe('hiResCover', () => {
  it('troca o tamanho das capas do googleusercontent', () => {
    expect(hiResCover('https://lh3.googleusercontent.com/abc=w60-h60-l90-rj')).toBe(
      'https://lh3.googleusercontent.com/abc=w800-h800-l90-rj',
    );
  });
  it('mantém outras URLs', () => {
    expect(hiResCover('https://i.ytimg.com/vi/x/hqdefault.jpg')).toBe(
      'https://i.ytimg.com/vi/x/hqdefault.jpg',
    );
    expect(hiResCover(null)).toBeNull();
  });
});
