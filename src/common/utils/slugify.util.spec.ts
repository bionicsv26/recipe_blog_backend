import { slugify, ensureSlug } from './slugify.util';

describe('slugify', () => {
  it('транслитерирует кириллицу', () => {
    expect(slugify('Борщ с мясом')).toBe('borshch-s-myasom');
  });

  it('REC-20: украинские буквы не теряются', () => {
    expect(slugify('їжак')).toBe('yizhak');
    expect(slugify('ґанок')).toBe('ganok');
    expect(slugify('Євгенія')).toBe('yevgeniya');
  });

  it('REC-19: обрезает краевые дефисы', () => {
    expect(slugify('--Суп--')).toBe('sup');
    expect(slugify('  Суп  ')).toBe('sup');
    expect(slugify('!!!')).toBe('');
  });

  it('CMN-02: NFC — разложенное й совпадает с готовым', () => {
    expect(slugify('и\u0306')).toBe(slugify('й'));
    expect(slugify('е\u0308')).toBe(slugify('ё'));
  });

  it('CMN-03: ограничивает длину и не оставляет хвостовой дефис', () => {
    const result = slugify('щ'.repeat(200));
    expect(result.length).toBeLessThanOrEqual(120);
    expect(result.endsWith('-')).toBe(false);
  });

  it('документирует удаление ъ/ь (поведение не менялось)', () => {
    expect(slugify('объезд')).toBe('obezd');
    expect(slugify('соль')).toBe('sol');
  });

  it('вырезает emoji и прочую пунктуацию', () => {
    expect(slugify('Суп 🍲')).toBe('sup');
  });

  it('пустой ввод даёт пустую строку', () => {
    expect(slugify('')).toBe('');
    expect(slugify('???')).toBe('');
  });
});

describe('ensureSlug', () => {
  it('REC-18: непустой результат для непроизносимого ввода', () => {
    expect(ensureSlug('???', 'recipe')).toMatch(/^recipe-[a-f0-9]{8}$/);
  });

  it('REC-22: зарезервированные слова получают суффикс', () => {
    expect(ensureSlug('my')).toBe('my-2');
    expect(ensureSlug('popular')).toBe('popular-2');
  });

  it('обычный ввод проходит без изменений', () => {
    expect(ensureSlug('Борщ')).toBe('borshch');
  });

  it('ensureSlug идемпотентен для мусорного ввода', () => {
    expect(ensureSlug('???', 'tag')).toBe(ensureSlug('???', 'tag'));
    expect(ensureSlug('???', 'tag')).not.toBe(ensureSlug('!!!', 'tag'));
  });
});
