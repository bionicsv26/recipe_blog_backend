import { createHash } from 'node:crypto';

const MAX_SLUG_LENGTH = 120;

// Зарегистрированные роуты перекрывают :slug — рецепт со slug 'my'
// недостижим, потому что Express сначала матчит /recipes/my.
const RESERVED_SLUGS = new Set([
  'my',
  'new',
  'edit',
  'popular',
  'search',
  'admin',
  'similar',
]);

const ruToEnMap: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  // REC-20: украинские
  є: 'ye',
  і: 'i',
  ї: 'yi',
  ґ: 'g',
  // белорусская
  ў: 'u',
};

/**
 * Чистая функция: строка → slug. Может вернуть '' — вызывающий код
 * обязан обработать это через ensureSlug.
 */
export function slugify(text: string): string {
  // CMN-02: разложенное 'й' (и + U+0306) иначе теряло breve и давало 'i'.
  const normalized = text.normalize('NFC').toLowerCase();

  let transliterated = '';
  // CMN-04: for...of идёт по кодпоинтам, split('') рвал суррогатные пары.
  for (const char of normalized) {
    const mapped = ruToEnMap[char];
    // REC-21: `|| char` делал записи ъ/ь мёртвыми — теперь явно.
    transliterated += mapped !== undefined ? mapped : char;
  }

  return transliterated
    .replace(/[^a-z0-9 -]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '') // REC-19: краевые дефисы
    .slice(0, MAX_SLUG_LENGTH) // CMN-03: щ→shch раздувает вчетверо
    .replace(/-+$/g, ''); // срез мог оборвать по дефису
}

/**
 * Гарантирует непустой и незарезервированный slug.
 * REC-18 / CAT-05 / TAG-08: пустой slug делал сущность недостижимой по URL.
 */
export function ensureSlug(text: string, fallbackPrefix = 'item'): string {
  const base = slugify(text);

  if (!base) {
    // Детерминированный хвост: один и тот же ввод всегда даёт один slug.
    // Случайный ломал бы любой код, вызывающий ensureSlug дважды.
    const digest = createHash('sha256').update(text).digest('hex').slice(0, 8);
    return `${fallbackPrefix}-${digest}`;
  }

  return RESERVED_SLUGS.has(base) ? `${base}-2` : base;
}
