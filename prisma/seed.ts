import { PrismaClient, Role, Difficulty } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

const { EASY, MEDIUM, HARD } = Difficulty;

// ─── Пользователи ────────────────────────────────────────────────

const chefsData = [
  {
    key: 'mario',
    email: 'chef@recipeblog.dev',
    username: 'chef_mario',
    bio: 'Шеф-повар с 10-летним стажем. Люблю классическую итальянскую кухню.',
  },
  {
    key: 'olga',
    email: 'olga.chef@recipeblog.dev',
    username: 'chef_olga',
    bio: 'Готовлю традиционную русскую и домашнюю кухню.',
  },
  {
    key: 'kenji',
    email: 'kenji.chef@recipeblog.dev',
    username: 'chef_kenji',
    bio: 'Азиатская кухня: от простого к сложному.',
  },
  {
    key: 'pierre',
    email: 'pierre.chef@recipeblog.dev',
    username: 'chef_pierre',
    bio: 'Французская школа, соусы и выпечка.',
  },
  {
    key: 'nino',
    email: 'nino.chef@recipeblog.dev',
    username: 'chef_nino',
    bio: 'Грузинская кухня и блюда на огне.',
  },
  {
    key: 'diego',
    email: 'diego.chef@recipeblog.dev',
    username: 'chef_diego',
    bio: 'Яркая латиноамериканская и средиземноморская еда.',
  },
] as const;

type ChefKey = (typeof chefsData)[number]['key'];

const readersData = [
  {
    email: 'user@recipeblog.dev',
    username: 'anna_foodie',
    bio: 'Любитель готовить дома и пробовать новые десерты.',
  },
  {
    email: 'ivan@recipeblog.dev',
    username: 'ivan_cooks',
    bio: 'Учусь готовить по выходным.',
  },
  {
    email: 'maria@recipeblog.dev',
    username: 'maria_home',
    bio: 'Готовлю для большой семьи.',
  },
  {
    email: 'alex@recipeblog.dev',
    username: 'alex_grill',
    bio: 'Всё, что можно пожарить на гриле.',
  },
  {
    email: 'kate@recipeblog.dev',
    username: 'kate_green',
    bio: 'Люблю овощи и лёгкие блюда.',
  },
];

// ─── Категории и теги ────────────────────────────────────────────

const categoriesData = [
  // [slug, name, description]
  [
    'pasta-and-risotto',
    'Паста и ризотто',
    'Традиционные итальянские блюда из пасты и риса',
  ],
  [
    'desserts-and-baking',
    'Десерты и выпечка',
    'Сладкие торты, пирожные и домашняя выпечка',
  ],
  ['soups', 'Супы', 'Горячие и холодные супы со всего мира'],
  ['salads', 'Салаты', 'Свежие и сытные салаты'],
  ['meat', 'Мясные блюда', 'Говядина, свинина и баранина'],
  ['poultry', 'Блюда из птицы', 'Курица, утка и индейка'],
  ['fish-and-seafood', 'Рыба и морепродукты', 'Блюда из рыбы и даров моря'],
  ['breakfast', 'Завтраки', 'Идеи для хорошего начала дня'],
  ['appetizers', 'Закуски', 'Закуски к столу и перекусы'],
  ['vegetarian-dishes', 'Вегетарианские блюда', 'Блюда без мяса и рыбы'],
  ['drinks', 'Напитки', 'Горячие и холодные напитки'],
  ['sauces', 'Соусы и заправки', 'Базовые и авторские соусы'],
  ['asian', 'Азиатская кухня', 'Блюда стран Азии'],
] as const;

type CategorySlug = (typeof categoriesData)[number][0];

const tagsData = [
  // [slug, name]
  ['italian', 'Итальянская кухня'],
  ['quick-dinner', 'Быстрый ужин'],
  ['vegetarian', 'Вегетарианское'],
  ['holiday', 'Праздничный стол'],
  ['russian', 'Русская кухня'],
  ['french', 'Французская кухня'],
  ['georgian', 'Грузинская кухня'],
  ['spicy', 'Острое'],
  ['healthy', 'Полезное'],
] as const;

type TagSlug = (typeof tagsData)[number][0];

// ─── Рецепты ─────────────────────────────────────────────────────

interface RecipeSeed {
  chef: ChefKey;
  title: string;
  slug: string;
  description: string;
  categories: CategorySlug[];
  tags: TagSlug[];
  difficulty: Difficulty;
  prepTime: number;
  cookTime: number;
  servings: number;
  coverImageUrl?: string;
  isPublished?: boolean; // по умолчанию true
  noReviews?: boolean;
  gallery?: boolean; // переопределяет «каждый пятый с галереей»
  ingredients: string[]; // "Название|количество|единица"
  steps: string[];
}

const recipesData: RecipeSeed[] = [
  // ── chef_mario ──
  {
    chef: 'mario',
    title: 'Классическая Римская Карбонара',
    slug: 'klassicheskaya-rimskaya-karbonara',
    description:
      'Аутентичный рецепт без сливок: только гуанчиале, желтки и сыр Пекорино Романо.',
    categories: ['pasta-and-risotto'],
    tags: ['italian', 'quick-dinner'],
    difficulty: EASY,
    prepTime: 10,
    cookTime: 15,
    servings: 2,
    coverImageUrl:
      'https://images.unsplash.com/photo-1612874742237-6526221588e3?w=800',
    ingredients: [
      'Спагетти|200|г',
      'Гуанчиале (или панчетта)|100|г',
      'Яичные желтки|3|шт',
      'Сыр Пекорино Романо|50|г',
      'Свежемолотый черный перец|1|ч. л.',
    ],
    steps: [
      'Взбейте желтки с тертым Пекорино и щедрой порцией перца.',
      'Обжарьте гуанчиале до хрустящей корочки и снимите сковороду с огня.',
      'Отварите спагетти al dente, смешайте с мясом, яичной смесью и водой от варки.',
    ],
  },
  {
    chef: 'mario',
    title: 'Нежный домашний Тирамису',
    slug: 'nezhnyy-domashniy-tiramisu',
    description: 'Воздушный кофейный десерт с маскарпоне и печеньем савоярди.',
    categories: ['desserts-and-baking'],
    tags: ['italian', 'holiday'],
    difficulty: MEDIUM,
    prepTime: 25,
    cookTime: 0,
    servings: 6,
    coverImageUrl:
      'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=800',
    ingredients: [
      'Маскарпоне|500|г',
      'Печенье Савоярди|200|г',
      'Эспрессо|250|мл',
      'Куриные яйца|4|шт',
      'Сахарная пудра|100|г',
      'Какао-порошок|2|ст. л.',
    ],
    steps: [
      'Взбейте желтки с пудрой, добавьте маскарпоне и введите взбитые белки.',
      'Обмакивайте савоярди в кофе и выкладывайте слоями, чередуя с кремом.',
      'Охлаждайте минимум 4 часа и посыпьте какао.',
    ],
  },
  {
    chef: 'mario',
    title: 'Ризотто с белыми грибами',
    slug: 'rizotto-s-belymi-gribami',
    description: 'Кремовое ризотто с пармезаном и ароматными грибами.',
    categories: ['pasta-and-risotto', 'vegetarian-dishes'],
    tags: ['italian', 'vegetarian'],
    difficulty: MEDIUM,
    prepTime: 15,
    cookTime: 30,
    servings: 4,
    ingredients: [
      'Рис арборио|300|г',
      'Белые грибы|300|г',
      'Овощной бульон|1|л',
      'Лук-шалот|2|шт',
      'Пармезан|60|г',
      'Сливочное масло|40|г',
    ],
    steps: [
      'Обжарьте грибы и отложите.',
      'Пассеруйте шалот, добавьте рис и прогрейте 2 минуты.',
      'Подливайте горячий бульон по половнику, постоянно помешивая.',
      'Вмешайте грибы, масло и пармезан.',
    ],
  },
  {
    chef: 'mario',
    title: 'Брускетта с томатами и базиликом',
    slug: 'brusketta-s-tomatami',
    description: 'Простая летняя закуска на хрустящем хлебе.',
    categories: ['appetizers', 'vegetarian-dishes'],
    tags: ['italian', 'vegetarian'],
    difficulty: EASY,
    prepTime: 10,
    cookTime: 5,
    servings: 4,
    ingredients: [
      'Чиабатта|1|шт',
      'Помидоры|4|шт',
      'Базилик|1|пучок',
      'Чеснок|1|зубчик',
      'Оливковое масло|3|ст. л.',
    ],
    steps: [
      'Нарежьте томаты и базилик, заправьте маслом и солью.',
      'Подсушите ломтики хлеба и натрите чесноком.',
      'Выложите начинку на хлеб.',
    ],
  },
  {
    chef: 'mario',
    title: 'Соус Песто Дженовезе',
    slug: 'sous-pesto-dzhenoveze',
    description: 'Домашний песто из свежего базилика.',
    categories: ['sauces', 'vegetarian-dishes'],
    tags: ['italian', 'vegetarian'],
    difficulty: EASY,
    prepTime: 15,
    cookTime: 0,
    servings: 6,
    ingredients: [
      'Базилик|80|г',
      'Кедровые орехи|30|г',
      'Пармезан|50|г',
      'Чеснок|1|зубчик',
      'Оливковое масло|100|мл',
    ],
    steps: [
      'Разотрите чеснок с орехами и солью.',
      'Добавьте базилик и измельчите.',
      'Вмешайте сыр и масло.',
    ],
  },

  // ── chef_olga ──
  {
    chef: 'olga',
    title: 'Наваристый борщ',
    slug: 'navaristyy-borshch',
    description: 'Классический борщ на говяжьем бульоне.',
    categories: ['soups'],
    tags: ['russian', 'holiday'],
    difficulty: MEDIUM,
    prepTime: 30,
    cookTime: 120,
    servings: 8,
    ingredients: [
      'Говядина на кости|700|г',
      'Свекла|2|шт',
      'Капуста|400|г',
      'Картофель|3|шт',
      'Морковь|1|шт',
      'Томатная паста|2|ст. л.',
    ],
    steps: [
      'Сварите бульон из говядины.',
      'Потушите свеклу с томатной пастой.',
      'Добавьте в бульон картофель и капусту.',
      'Введите зажарку и свеклу, дайте настояться.',
    ],
  },
  {
    chef: 'olga',
    title: 'Салат Оливье',
    slug: 'salat-olive',
    description: 'Тот самый новогодний салат.',
    categories: ['salads'],
    tags: ['russian', 'holiday'],
    difficulty: EASY,
    prepTime: 25,
    cookTime: 30,
    servings: 6,
    ingredients: [
      'Картофель|4|шт',
      'Морковь|2|шт',
      'Яйца|4|шт',
      'Докторская колбаса|300|г',
      'Соленые огурцы|3|шт',
      'Зеленый горошек|200|г',
      'Майонез|150|г',
    ],
    steps: [
      'Отварите овощи и яйца, остудите.',
      'Нарежьте все мелким кубиком.',
      'Смешайте с горошком и майонезом.',
    ],
  },
  {
    chef: 'olga',
    title: 'Пышные сырники',
    slug: 'pyshnye-syrniki',
    description: 'Нежные сырники из творога.',
    categories: ['breakfast'],
    tags: ['russian', 'quick-dinner'],
    difficulty: EASY,
    prepTime: 10,
    cookTime: 15,
    servings: 3,
    ingredients: [
      'Творог|500|г',
      'Яйцо|1|шт',
      'Сахар|3|ст. л.',
      'Мука|4|ст. л.',
      'Растительное масло|2|ст. л.',
    ],
    steps: [
      'Смешайте творог, яйцо, сахар и муку.',
      'Сформируйте сырники и обваляйте в муке.',
      'Обжарьте на слабом огне с двух сторон.',
    ],
  },
  {
    chef: 'olga',
    title: 'Бефстроганов',
    slug: 'befstroganov',
    description: 'Нежная говядина в сметанном соусе.',
    categories: ['meat'],
    tags: ['russian'],
    difficulty: MEDIUM,
    prepTime: 15,
    cookTime: 30,
    servings: 4,
    ingredients: [
      'Говяжья вырезка|600|г',
      'Лук|2|шт',
      'Сметана|200|г',
      'Мука|1|ст. л.',
      'Горчица|1|ч. л.',
    ],
    steps: [
      'Нарежьте мясо тонкой соломкой и быстро обжарьте.',
      'Обжарьте лук, добавьте муку.',
      'Влейте сметану с горчицей, верните мясо и потушите.',
    ],
  },
  {
    chef: 'olga',
    title: 'Клюквенный морс',
    slug: 'klyukvennyy-mors',
    description: 'Освежающий напиток из клюквы.',
    categories: ['drinks'],
    tags: ['russian', 'healthy'],
    difficulty: EASY,
    prepTime: 10,
    cookTime: 10,
    servings: 6,
    ingredients: ['Клюква|300|г', 'Вода|2|л', 'Сахар|120|г'],
    steps: [
      'Разомните ягоды и отожмите сок.',
      'Прокипятите жмых с водой и сахаром, процедите.',
      'Остудите и влейте сок.',
    ],
  },

  // ── chef_kenji ──
  {
    chef: 'kenji',
    title: 'Рамен с курицей',
    slug: 'ramen-s-kuritsey',
    description: 'Ароматный бульон, лапша и яйцо с мягким желтком.',
    categories: ['soups', 'asian'],
    tags: ['holiday'],
    difficulty: HARD,
    prepTime: 30,
    cookTime: 180,
    servings: 4,
    ingredients: [
      'Куриные каркасы|1|кг',
      'Лапша рамен|400|г',
      'Соевый соус|80|мл',
      'Яйца|4|шт',
      'Имбирь|30|г',
      'Зеленый лук|1|пучок',
    ],
    steps: [
      'Варите бульон с имбирем не менее 3 часов.',
      'Отварите яйца 6 минут и замаринуйте в соевом соусе.',
      'Отварите лапшу.',
      'Соберите порции: соус, бульон, лапша, начинки.',
    ],
  },
  {
    chef: 'kenji',
    title: 'Жареный рис с яйцом',
    slug: 'zharenyy-ris-s-yaytsom',
    description: 'Быстрый ужин из вчерашнего риса.',
    categories: ['asian', 'vegetarian-dishes'],
    tags: ['quick-dinner', 'vegetarian'],
    difficulty: EASY,
    prepTime: 5,
    cookTime: 10,
    servings: 2,
    ingredients: [
      'Отварной рис|400|г',
      'Яйца|2|шт',
      'Соевый соус|2|ст. л.',
      'Зеленый горошек|100|г',
      'Кунжутное масло|1|ст. л.',
    ],
    steps: [
      'Раскалите вок и быстро обжарьте яйца.',
      'Добавьте рис и горошек.',
      'Влейте соус и кунжутное масло.',
    ],
  },
  {
    chef: 'kenji',
    title: 'Курица терияки',
    slug: 'kuritsa-teriyaki',
    description: 'Сочная курица в сладко-соленой глазури.',
    categories: ['poultry', 'asian'],
    tags: ['quick-dinner'],
    difficulty: EASY,
    prepTime: 10,
    cookTime: 20,
    servings: 3,
    ingredients: [
      'Куриные бедра без кости|600|г',
      'Соевый соус|60|мл',
      'Мирин|60|мл',
      'Сахар|1|ст. л.',
      'Кунжут|1|ст. л.',
    ],
    steps: [
      'Обжарьте курицу кожей вниз.',
      'Переверните и влейте соус, мирин и сахар.',
      'Уварите до глазури и посыпьте кунжутом.',
    ],
  },
  {
    chef: 'kenji',
    title: 'Том Ям с креветками',
    slug: 'tom-yam-s-krevetkami',
    description: 'Острый и кислый тайский суп.',
    categories: ['soups', 'fish-and-seafood', 'asian'],
    tags: ['spicy'],
    difficulty: MEDIUM,
    prepTime: 20,
    cookTime: 25,
    servings: 4,
    ingredients: [
      'Креветки|400|г',
      'Кокосовое молоко|400|мл',
      'Паста том ям|2|ст. л.',
      'Грибы|200|г',
      'Лемонграсс|2|стебля',
      'Лайм|1|шт',
    ],
    steps: [
      'Прокипятите бульон с лемонграссом.',
      'Добавьте пасту и грибы.',
      'Влейте кокосовое молоко, положите креветки на 3 минуты.',
      'Добавьте сок лайма.',
    ],
  },
  {
    chef: 'kenji',
    title: 'Холодный матча латте',
    slug: 'holodnyy-matcha-latte',
    description: 'Бодрящий напиток с японским чаем.',
    categories: ['drinks'],
    tags: ['healthy', 'vegetarian'],
    difficulty: EASY,
    prepTime: 5,
    cookTime: 0,
    servings: 1,
    ingredients: [
      'Матча|1|ч. л.',
      'Горячая вода|50|мл',
      'Молоко|200|мл',
      'Лед|5|кубиков',
      'Мед|1|ч. л.',
    ],
    steps: [
      'Взбейте матчу с горячей водой.',
      'Налейте в стакан со льдом молоко и мед.',
      'Сверху влейте матчу.',
    ],
  },

  // ── chef_pierre ──
  {
    chef: 'pierre',
    title: 'Французский луковый суп',
    slug: 'frantsuzskiy-lukovyy-sup',
    description: 'Карамелизованный лук и сырные гренки.',
    categories: ['soups'],
    tags: ['french'],
    difficulty: MEDIUM,
    prepTime: 20,
    cookTime: 80,
    servings: 4,
    ingredients: [
      'Лук|1|кг',
      'Говяжий бульон|1.2|л',
      'Белое вино|150|мл',
      'Багет|1|шт',
      'Грюйер|150|г',
      'Сливочное масло|50|г',
    ],
    steps: [
      'Медленно карамелизуйте лук 40 минут.',
      'Влейте вино и выпарите.',
      'Добавьте бульон и варите 30 минут.',
      'Накройте гренками с сыром и запеките.',
    ],
  },
  {
    chef: 'pierre',
    title: 'Крем-брюле',
    slug: 'krem-bryule',
    description: 'Ванильный крем с карамельной корочкой.',
    categories: ['desserts-and-baking'],
    tags: ['french', 'holiday'],
    difficulty: MEDIUM,
    prepTime: 15,
    cookTime: 45,
    servings: 4,
    ingredients: [
      'Сливки 33%|400|мл',
      'Желтки|5|шт',
      'Сахар|80|г',
      'Стручок ванили|1|шт',
    ],
    steps: [
      'Прогрейте сливки с ванилью.',
      'Смешайте желтки с частью сахара и влейте сливки.',
      'Запекайте на водяной бане при 150°C, охладите.',
      'Посыпьте сахаром и карамелизуйте горелкой.',
    ],
  },
  {
    chef: 'pierre',
    title: 'Голландский соус',
    slug: 'gollandskiy-sous',
    description: 'Классическая эмульсия из желтков и масла.',
    categories: ['sauces'],
    tags: ['french'],
    difficulty: HARD,
    prepTime: 10,
    cookTime: 10,
    servings: 4,
    ingredients: [
      'Желтки|3|шт',
      'Сливочное масло|200|г',
      'Лимонный сок|1|ст. л.',
      'Вода|1|ст. л.',
    ],
    steps: [
      'Растопите масло.',
      'Взбивайте желтки с водой на водяной бане.',
      'Тонкой струйкой вливайте масло, добавьте лимонный сок.',
    ],
  },
  {
    chef: 'pierre',
    title: 'Омлет по-французски',
    slug: 'omlet-po-frantsuzski',
    description: 'Нежный омлет с кремовой серединой.',
    categories: ['breakfast', 'vegetarian-dishes'],
    tags: ['french', 'quick-dinner', 'vegetarian'],
    difficulty: MEDIUM,
    prepTime: 3,
    cookTime: 4,
    servings: 1,
    ingredients: ['Яйца|3|шт', 'Сливочное масло|15|г', 'Шнитт-лук|1|ст. л.'],
    steps: [
      'Взбейте яйца с солью.',
      'Вылейте на сковороду с маслом и активно помешивайте.',
      'Сверните рулетом и посыпьте луком.',
    ],
  },
  {
    chef: 'pierre',
    title: 'Конфи из утиных ножек',
    slug: 'konfi-iz-utinyh-nozhek',
    description: 'Утка, медленно томленная в собственном жире.',
    categories: ['poultry'],
    tags: ['french', 'holiday'],
    difficulty: HARD,
    prepTime: 30,
    cookTime: 180,
    servings: 4,
    ingredients: [
      'Утиные ножки|4|шт',
      'Утиный жир|800|г',
      'Крупная соль|40|г',
      'Тимьян|5|веточек',
      'Чеснок|4|зубчика',
    ],
    steps: [
      'Натрите ножки солью и тимьяном, оставьте на ночь.',
      'Смойте соль и обсушите.',
      'Томите в жире при 120°C около 3 часов.',
      'Обжарьте кожу до хруста.',
    ],
  },

  // ── chef_nino ──
  {
    chef: 'nino',
    title: 'Хачапури по-аджарски',
    slug: 'hachapuri-po-adzharski',
    description: 'Лодочка из теста с сыром и желтком.',
    categories: ['desserts-and-baking', 'breakfast'],
    tags: ['georgian', 'vegetarian'],
    difficulty: MEDIUM,
    prepTime: 90,
    cookTime: 15,
    servings: 4,
    ingredients: [
      'Мука|500|г',
      'Молоко|300|мл',
      'Дрожжи|7|г',
      'Сулугуни|400|г',
      'Яйца|4|шт',
      'Сливочное масло|60|г',
    ],
    steps: [
      'Замесите тесто и дайте подойти.',
      'Сформируйте лодочки и наполните сыром.',
      'Выпекайте при 240°C.',
      'Добавьте желток и масло.',
    ],
  },
  {
    chef: 'nino',
    title: 'Харчо из говядины',
    slug: 'harcho-iz-govyadiny',
    description: 'Густой пряный суп с рисом и ткемали.',
    categories: ['soups', 'meat'],
    tags: ['georgian', 'spicy'],
    difficulty: MEDIUM,
    prepTime: 20,
    cookTime: 120,
    servings: 6,
    ingredients: [
      'Говяжья грудинка|700|г',
      'Рис|100|г',
      'Грецкие орехи|80|г',
      'Ткемали|3|ст. л.',
      'Хмели-сунели|1|ст. л.',
    ],
    steps: [
      'Сварите бульон.',
      'Добавьте рис и обжаренный лук.',
      'Введите орехи, ткемали и специи.',
      'Дайте настояться с зеленью.',
    ],
  },
  {
    chef: 'nino',
    title: 'Шашлык из свинины',
    slug: 'shashlyk-iz-svininy',
    description: 'Сочный шашлык в луковом маринаде.',
    categories: ['meat'],
    tags: ['georgian', 'holiday'],
    difficulty: EASY,
    prepTime: 240,
    cookTime: 25,
    servings: 6,
    ingredients: [
      'Свиная шея|1.5|кг',
      'Лук|4|шт',
      'Соль|1|ст. л.',
      'Черный перец|1|ч. л.',
      'Кориандр|1|ч. л.',
    ],
    steps: [
      'Нарежьте мясо крупными кубиками.',
      'Замаринуйте с луком и специями на 4 часа.',
      'Жарьте на углях, переворачивая.',
    ],
  },
  {
    chef: 'nino',
    title: 'Пхали из шпината',
    slug: 'phali-iz-shpinata',
    description: 'Овощная закуска с ореховой заправкой.',
    categories: ['appetizers', 'vegetarian-dishes'],
    tags: ['georgian', 'vegetarian', 'healthy'],
    difficulty: EASY,
    prepTime: 20,
    cookTime: 5,
    servings: 4,
    ingredients: [
      'Шпинат|500|г',
      'Грецкие орехи|150|г',
      'Чеснок|2|зубчика',
      'Кинза|1|пучок',
      'Гранат|0.5|шт',
    ],
    steps: [
      'Бланшируйте шпинат и отожмите.',
      'Измельчите орехи с чесноком и кинзой.',
      'Смешайте, сформируйте шарики, украсьте гранатом.',
    ],
  },
  {
    chef: 'nino',
    title: 'Цыпленок табака',
    slug: 'tsyplenok-tabaka',
    description: 'Хрустящий цыпленок под прессом.',
    categories: ['poultry'],
    tags: ['georgian'],
    difficulty: MEDIUM,
    prepTime: 30,
    cookTime: 40,
    servings: 2,
    ingredients: [
      'Цыпленок|1|шт',
      'Чеснок|3|зубчика',
      'Аджика|1|ст. л.',
      'Сливочное масло|40|г',
    ],
    steps: [
      'Разрежьте цыпленка по грудке и отбейте.',
      'Натрите аджикой и солью.',
      'Жарьте под прессом по 20 минут с каждой стороны.',
      'Смажьте чесночным маслом.',
    ],
  },

  // ── chef_diego ──
  {
    chef: 'diego',
    title: 'Гуакамоле',
    slug: 'guakamole',
    description: 'Мексиканская закуска из спелого авокадо.',
    categories: ['appetizers', 'sauces', 'vegetarian-dishes'],
    tags: ['vegetarian', 'spicy', 'healthy'],
    difficulty: EASY,
    prepTime: 10,
    cookTime: 0,
    servings: 4,
    ingredients: [
      'Авокадо|3|шт',
      'Лайм|1|шт',
      'Красный лук|0.5|шт',
      'Чили|1|шт',
      'Кинза|1|пучок',
    ],
    steps: [
      'Разомните авокадо вилкой.',
      'Добавьте мелко нарезанные лук, чили и кинзу.',
      'Приправьте соком лайма и солью.',
    ],
  },
  {
    chef: 'diego',
    title: 'Севиче из белой рыбы',
    slug: 'seviche-iz-beloy-ryby',
    description: 'Свежая рыба, маринованная в лайме.',
    categories: ['fish-and-seafood', 'appetizers'],
    tags: ['healthy', 'spicy'],
    difficulty: MEDIUM,
    prepTime: 30,
    cookTime: 0,
    servings: 4,
    ingredients: [
      'Филе морского окуня|500|г',
      'Лаймы|6|шт',
      'Красный лук|1|шт',
      'Чили|1|шт',
      'Кинза|1|пучок',
    ],
    steps: [
      'Используйте свежезамороженную рыбу и нарежьте кубиками.',
      'Залейте соком лайма на 15 минут в холодильнике.',
      'Добавьте лук, чили и кинзу, подавайте сразу.',
    ],
  },
  {
    chef: 'diego',
    title: 'Паэлья с морепродуктами',
    slug: 'paelya-s-moreproduktami',
    description: 'Испанский рис с шафраном.',
    categories: ['pasta-and-risotto', 'fish-and-seafood'],
    tags: ['holiday'],
    difficulty: HARD,
    prepTime: 30,
    cookTime: 40,
    servings: 6,
    ingredients: [
      'Рис бомба|400|г',
      'Креветки|300|г',
      'Мидии|500|г',
      'Шафран|1|щепотка',
      'Рыбный бульон|1.2|л',
      'Сладкий перец|1|шт',
    ],
    steps: [
      'Обжарьте морепродукты и отложите.',
      'Пассеруйте овощи, добавьте рис и шафран.',
      'Влейте бульон и готовьте без помешивания.',
      'Выложите морепродукты сверху.',
    ],
  },
  {
    chef: 'diego',
    title: 'Греческий салат',
    slug: 'grecheskiy-salat',
    noReviews: true,
    description: 'Овощи, фета и оливки.',
    categories: ['salads', 'vegetarian-dishes'],
    tags: ['vegetarian', 'healthy', 'quick-dinner'],
    difficulty: EASY,
    prepTime: 15,
    cookTime: 0,
    servings: 2,
    ingredients: [
      'Помидоры|3|шт',
      'Огурец|1|шт',
      'Фета|150|г',
      'Оливки|80|г',
      'Оливковое масло|3|ст. л.',
    ],
    steps: [
      'Крупно нарежьте овощи.',
      'Добавьте оливки и фету.',
      'Заправьте маслом и орегано.',
    ],
  },
  {
    chef: 'diego',
    title: 'Шакшука',
    slug: 'shakshuka',
    description: 'Яйца в пряном томатном соусе.',
    categories: ['breakfast', 'vegetarian-dishes'],
    tags: ['vegetarian', 'spicy', 'quick-dinner'],
    difficulty: EASY,
    prepTime: 10,
    cookTime: 20,
    servings: 2,
    ingredients: [
      'Яйца|4|шт',
      'Томаты в собственном соку|400|г',
      'Сладкий перец|1|шт',
      'Лук|1|шт',
      'Зира|1|ч. л.',
    ],
    steps: [
      'Обжарьте лук и перец с зирой.',
      'Добавьте томаты и потушите.',
      'Сделайте углубления, вбейте яйца и накройте крышкой.',
    ],
  },
  // ── черновики ──
  {
    chef: 'olga',
    title: 'Окрошка на квасе',
    slug: 'okroshka-na-kvase',
    description: 'Летний холодный суп — черновик, пропорции ещё уточняются.',
    categories: ['soups'],
    tags: ['russian'],
    difficulty: EASY,
    prepTime: 25,
    cookTime: 20,
    servings: 6,
    isPublished: false,
    ingredients: [
      'Квас|1.5|л',
      'Картофель|3|шт',
      'Яйца|3|шт',
      'Огурцы|2|шт',
      'Редис|150|г',
      'Сметана|100|г',
    ],
    steps: [
      'Отварите картофель и яйца, остудите.',
      'Нарежьте всё мелким кубиком.',
      'Залейте квасом и заправьте сметаной.',
    ],
  },
  {
    chef: 'kenji',
    title: 'Гёдза со свининой',
    slug: 'gedza-so-svininoy',
    description: 'Японские пельмени — черновик, нужно снять фото складок.',
    categories: ['asian', 'appetizers'],
    tags: ['spicy'],
    difficulty: HARD,
    prepTime: 60,
    cookTime: 10,
    servings: 4,
    isPublished: false,
    ingredients: [
      'Тесто для гёдза|40|листов',
      'Свиной фарш|400|г',
      'Пекинская капуста|200|г',
      'Имбирь|20|г',
      'Соевый соус|3|ст. л.',
    ],
    steps: [
      'Смешайте фарш с капустой и имбирём.',
      'Слепите складки и обжарьте до корочки.',
      'Влейте воду и держите под крышкой 5 минут.',
    ],
  },
  {
    chef: 'diego',
    title: 'Чимичурри',
    slug: 'chimichurri',
    description: 'Аргентинский соус к мясу — черновик.',
    categories: ['sauces'],
    tags: ['vegetarian', 'spicy'],
    difficulty: EASY,
    prepTime: 15,
    cookTime: 0,
    servings: 8,
    isPublished: false,
    ingredients: [
      'Петрушка|1|пучок',
      'Чеснок|4|зубчика',
      'Оливковое масло|150|мл',
      'Красный винный уксус|3|ст. л.',
      'Орегано|1|ч. л.',
    ],
    steps: [
      'Мелко порубите петрушку с чесноком.',
      'Смешайте с маслом, уксусом и орегано.',
      'Дайте настояться час.',
    ],
  },
];

// ─── Отзывы ──────────────────────────────────────────────────────

const reviewTemplates = [
  { rating: 5, comment: 'Получилось идеально с первого раза!' },
  { rating: 5, comment: 'Вся семья в восторге, буду готовить еще.' },
  { rating: 4, comment: 'Отличный рецепт, добавил(а) чуть больше специй.' },
  { rating: 5, comment: 'Подробно и понятно, спасибо автору!' },
  {
    rating: 4,
    comment: 'Вкусно, но готовка заняла больше времени, чем указано.',
  },
  { rating: 3, comment: 'Неплохо, но в следующий раз изменю пропорции.' },
  { rating: 5, comment: 'Теперь это мой любимый рецепт.' },
  {
    rating: 2,
    comment: 'Не хватило специй, пришлось досаливать уже в тарелке.',
  },
  { rating: 1, comment: 'У меня не получилось, буду разбираться.' },
  { rating: 2, comment: 'Указанного времени оказалось мало, блюдо не дошло.' },
  { rating: 3, comment: 'Съедобно, но ожидал(а) большего.' },
  {
    rating: 1,
    comment: 'Пропорции мне не подошли, готовить повторно не буду.',
  },
  { rating: 2, comment: 'Шаги описаны слишком кратко, пришлось додумывать.' },
];

// ─── Сидирование ─────────────────────────────────────────────────

function requireId<K extends string>(ids: Map<K, string>, key: K): string {
  const id = ids.get(key);
  if (!id) throw new Error(`Не найден id для slug "${key}"`);
  return id;
}

async function createUser(
  data: { email: string; username: string; bio: string },
  role: Role,
  passwordHash: string,
) {
  return prisma.user.create({
    data: {
      email: data.email,
      passwordHash,
      role,
      profile: {
        create: {
          username: data.username,
          bio: data.bio,
          avatarUrl: `https://i.pravatar.cc/150?u=${data.username}`,
        },
      },
    },
  });
}

async function main() {
  console.log('🌱 Очистка базы данных...');
  await prisma.reviewImage.deleteMany();
  await prisma.review.deleteMany();
  await prisma.favorite.deleteMany();
  await prisma.recipeTag.deleteMany();
  await prisma.recipeCategory.deleteMany();
  await prisma.recipeStep.deleteMany();
  await prisma.recipeIngredient.deleteMany();
  await prisma.recipeImage.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.tag.deleteMany();
  await prisma.category.deleteMany();
  await prisma.profile.deleteMany();
  await prisma.user.deleteMany();

  console.log('👤 Создание пользователей...');
  const passwordHash = await argon2.hash('Password123');

  const admin = await createUser(
    {
      email: 'admin@recipeblog.dev',
      username: 'admin',
      bio: 'Главный редактор кулинарного портала',
    },
    Role.ADMIN,
    passwordHash,
  );

  const moderator = await prisma.user.create({
    data: {
      email: 'moderator@recipeblog.dev',
      passwordHash,
      role: Role.MODERATOR,
      profile: {
        create: {
          username: 'Модератор',
          firstName: 'Мод',
          lastName: 'Ератор',
          avatarUrl: 'https://i.pravatar.cc/150?u=moderator',
        },
      },
    },
  });
  console.log(`✅ Модератор: ${moderator.email} / Password123`);

  const chefIds = {} as Record<ChefKey, string>;
  for (const chef of chefsData) {
    chefIds[chef.key] = (await createUser(chef, Role.CHEF, passwordHash)).id;
  }

  const readers: Awaited<ReturnType<typeof createUser>>[] = [];
  for (const reader of readersData) {
    readers.push(await createUser(reader, Role.USER, passwordHash));
  }

  console.log('📂 Создание категорий...');
  const categoryIds = new Map<CategorySlug, string>();
  for (const [slug, name, description] of categoriesData) {
    const category = await prisma.category.create({
      data: { slug, name, description },
    });
    categoryIds.set(slug, category.id);
  }

  console.log('🏷️ Создание тегов...');
  const tagIds = new Map<TagSlug, string>();
  for (const [slug, name] of tagsData) {
    const tag = await prisma.tag.create({
      data: { slug, name, normalizedName: name.toLowerCase() },
    });
    tagIds.set(slug, tag.id);
  }

  console.log('🍳 Создание рецептов и отзывов...');
  let reviewsTotal = 0;

  for (const [index, r] of recipesData.entries()) {
    const published = r.isPublished ?? true;

    // у опубликованных от 2 до 4 отзывов от разных пользователей
    const reviewers = [...readers, admin];
    const reviews =
      published && !r.noReviews
        ? Array.from({ length: 2 + (index % 3) }, (_, i) => ({
            userId: reviewers[(index + i) % reviewers.length].id,
            ...reviewTemplates[(index * 2 + i) % reviewTemplates.length],
          }))
        : [];

    const average = reviews.length
      ? reviews.reduce((sum, x) => sum + x.rating, 0) / reviews.length
      : 0;

    const recipe = await prisma.recipe.create({
      data: {
        title: r.title,
        slug: r.slug,
        description: r.description,
        // для новых рецептов — случайные (но постоянные) фото-заглушки
        coverImageUrl:
          r.coverImageUrl ?? `https://picsum.photos/seed/${r.slug}/800/600`,
        prepTime: r.prepTime,
        cookTime: r.cookTime,
        totalTime: r.prepTime + r.cookTime,
        servings: r.servings,
        difficulty: r.difficulty,
        isPublished: published,
        viewsCount: published ? 50 + ((index * 37) % 400) : 0,
        averageRating: Math.round(average * 100) / 100,
        ratingsCount: reviews.length,
        authorId: chefIds[r.chef],
        categories: {
          create: r.categories.map((slug) => ({
            categoryId: requireId(categoryIds, slug),
          })),
        },
        tags: {
          create: r.tags.map((slug) => ({ tagId: requireId(tagIds, slug) })),
        },
        ingredients: {
          create: r.ingredients.map((line, i) => {
            const [name, amount, unit] = line.split('|');
            return { name, amount, unit, order: i + 1 };
          }),
        },
        steps: {
          create: r.steps.map((instruction, i) => ({
            stepNumber: i + 1,
            instruction,
          })),
        },
        ...(published && (r.gallery ?? index % 5 === 0)
          ? {
              images: {
                create: [1, 2].map((n) => ({
                  url: `https://picsum.photos/seed/${r.slug}-${n}/800/600`,
                  order: n,
                })),
              },
            }
          : {}),
      },
    });
    for (const [i, review] of reviews.entries()) {
      await prisma.review.create({
        data: {
          ...review,
          recipeId: recipe.id,
          // фото к первому отзыву на карбонару
          ...(index === 0 && i === 0
            ? {
                images: {
                  create: [
                    {
                      url: 'https://images.unsplash.com/photo-1546549032-9571cd6b27df?w=600',
                      order: 1,
                    },
                  ],
                },
              }
            : {}),
        },
      });
    }
    reviewsTotal += reviews.length;

    // каждый третий рецепт кому-то в избранное
    if (published && index % 3 === 0) {
      await prisma.favorite.create({
        data: {
          userId: readers[index % readers.length].id,
          recipeId: recipe.id,
        },
      });
    }
  }

  console.log(
    `✅ Готово: ${categoriesData.length} категорий, ${recipesData.length} рецептов, ` +
      `${chefsData.length} шефов, ${reviewsTotal} отзывов`,
  );
}

main()
  .catch((e) => {
    console.error('❌ Ошибка сидирования:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
