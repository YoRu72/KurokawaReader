// The filter lists of twelve real extensions in ten languages, written out by hand from their Kotlin (keiyoushi
// extensions-source, December 2026) in the shape the engine gives them (src/manga/engine.ts EngineField). Long lists are
// shortened; every word is as the extension writes it. Only names: nothing of what the sites hold.
const header = (name) => ({ kind: 'header', name }), line = { kind: 'separator', name: '' };
const select = (name, values, state = 0) => ({ kind: 'select', name, values, state }), text = (name) => ({ kind: 'text', name, state: '' }), check = (name, state = false) => ({ kind: 'check', name, state }), tri = (name) => ({ kind: 'tri', name, state: 0 });
const group = (name, fields) => ({ kind: 'group', name, fields }), checks = (name, l) => group(name, l.map((n) => check(n))), tris = (name, l) => group(name, l.map(tri)), sort = (name, values, index, ascending = false) => ({ kind: 'sort', name, values, state: { index, ascending } });
const GENRES = 'All|Action|Adult|Adventure|Comedy|Comic|Cooking|Doujinshi|Drama|Ecchi|Fantasy|Gender Bender|Harem|Hentai|Historical|Horror|Isekai|Josei|Lolicon|Manga|Manhua|Manhwa|Martial Arts|Mature|Mecha|Murim|Mystery|One Shot|Psychological|Romance|School Life|Sci-fi|Seinen|Shotacon|Shoujo|Shoujo Ai|Shounen|Shounen Ai|Slice of Life|Smut|Sports|Supernatural|Thriller|Tragedy|Webtoon|Yaoi|Yuri|Zombie|การ์ตูนที่จบแล้ว|ชีวิตประจำวัน|ตลก|เหนือธรรมชาติ|แฟนตาซี|โรแมนติก'.split('|');

module.exports = [
  { ext: 'all/mangadex', name: 'Filter Bay', lang: 'en', warning: 'mixed', fields: [
    text('Author'), check('Has available chapters'), group('Original language', [check('Japanese (Manga)'), check('Chinese (Manhua)'), check('Korean (Manhwa)')]), group('Content rating', [check('Safe', true), check('Suggestive', true), check('Erotica'), check('Pornographic')]),
    checks('Publication demographic', ['None', 'Shounen', 'Shoujo', 'Seinen', 'Josei']), checks('Status', ['Ongoing', 'Completed', 'Hiatus', 'Cancelled']),
    sort('Sort', ['Alphabetic', 'Chapter uploaded at', 'Number of follows', 'Content created at', 'Content info updated at', 'Relevance', 'Year', 'Rating'], 5), select('Created at', ['Any time', 'Last 24 hours', 'Last week', 'Last month', 'Last year']),
    group('Tags mode', [select('Included tags mode', ['And', 'Or']), select('Excluded tags mode', ['And', 'Or'], 1)]), tris('Content', ['Gore', 'Sexual Violence']), tris('Format', ['4-Koma', 'Adaptation', 'Anthology', 'Doujinshi', 'Full Color', 'Long Strip', 'Oneshot', 'Web Comic']),
    tris('Genre', ['Action', 'Adventure', "Boys' Love", 'Comedy', 'Crime', 'Drama', 'Fantasy', "Girls' Love", 'Historical', 'Horror', 'Isekai', 'Mecha', 'Mystery', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Thriller', 'Tragedy']), tris('Theme', ['Cooking', 'Harem', 'Loli', 'Magic', 'Martial Arts', 'School Life', 'Shota', 'Supernatural', 'Time Travel', 'Vampires', 'Zombies']) ] },
  { ext: 'lib-multisrc/madara', name: 'Madara Cove', lang: 'en', warning: 'mixed', fields: [
    text('Author'), text('Artist'), text('Year of Released'), checks('Status', ['Completed', 'Ongoing', 'Canceled', 'On Hold', 'Upcoming']), select('Order By', ['Relevance', 'Latest', 'A-Z', 'Rating', 'Trending', 'Most Views', 'New']), select('Adult Content', ['All', 'None', 'Only']),
    line, header('Genres filter may not work for all sources'), select('Genre condition', ['OR', 'AND']), checks('Genres', ['Action', 'Adventure', 'Comedy', 'Fantasy', 'Harem', 'Isekai', 'Manhua', 'Manhwa', 'Romance', 'School Life', 'Seinen', 'Shounen', 'Slice of Life']) ] },
  { ext: 'ar/arabtoons', name: 'Mina', lang: 'ar', warning: 'mixed', fields: [
    sort('الترتيب حسب', ['أفضل تطابق', 'آخر فصل', 'تاريخ الإضافة', 'الأعلى تقييماً', 'المشاهدات', 'مشاهدات 90 يوم', 'مشاهدات 30 يوم', 'مشاهدات أسبوع', 'المتابعين', 'الاسم', 'سنة الإصدار'], 0), checks('النوع', ['مانجا', 'مانهوا', 'كوميكس']), checks('الحالة', ['مستمر', 'مكتمل', 'متوقف', 'ملغى']),
    select('مطابقة التصنيفات', ['أو', 'و']), tris('التصنيفات', ['أكشن', 'مغامرات', 'كوميدي', 'دراما', 'فانتازيا', 'حريم', 'رعب', 'رومانسي', 'خيال علمي', 'حياة مدرسية', 'شريحة من الحياة', 'خارق للطبيعة']) ] },
  { ext: 'ar/teamx', name: 'Rasif', lang: 'ar', warning: 'mixed', fields: [
    header('ملاحظة: تُهمل عوامل التصفية عند البحث'), line, select('النوع', ['الكل', 'مانجا ياباني', 'مانهوا كورية', 'مانها صينية']), select('الحالة', ['الكل', 'مستمرة', 'متوقف', 'مكتمل']), select('التصنيفات', ['الكل', 'أكشن', 'إثارة', 'خيال', 'دراما', 'رومانسي', 'شونين', 'فنون قتال']) ] },
  { ext: 'es/ikigaimangas', name: 'Bahía', lang: 'es', warning: 'mixed', fields: [
    sort('Ordenar por', ['Nombre', 'Creado en', 'Actualización más reciente', 'Número de favoritos', 'Número de valoración', 'Número de vistas'], 2), select('Contenido', ['Todos', 'Seguro', '+18']), checks('Estados', ['Abandonada', 'Cancelada', 'Completa', 'En Curso', 'Hiatus']),
    checks('Géneros', ['+18', 'Acción', 'Adulto', 'Apocalíptico', 'Artes Marciales', 'Aventura', 'Boys Love', 'Ciencia Ficción', 'Comedia', 'Drama', 'Ecchi', 'Fantasía', 'Gender Bender', 'Harem', 'Harem Inverso', 'Histórico', 'Isekai', 'Manga', 'Misterio', 'Oneshot', 'Recuentos de la vida', 'Reencarnación', 'Romance', 'Seinen', 'Shonen', 'Shoujo', 'Sistema', 'Vida Escolar', 'Yuri']) ] },
  { ext: 'tr/mangadenizi', name: 'Liman', lang: 'tr', warning: 'safe', fields: [
    select('Sıralama', ['Varsayılan', 'En Popüler', 'Son Güncellenen', 'En Yüksek Puan', 'Alfabetik (A-Z)', 'Yıl (Yeni-Eski)']), select('Durum', ['Tümü', 'Devam Ediyor', 'Tamamlandı', 'Ara Verildi', 'İptal Edildi']),
    select('Kategori', ['Tümü', 'Aksiyon', 'Bilim Kurgu', 'Doğaüstü', 'Dövüş Sanatları', 'Dram', 'Ecchi', 'Fantastik', 'Gerilim', 'Gizem', 'Hayattan Bir Parça', 'Komedi', 'Korku', 'Macera', 'Psikolojik', 'Romantizm', 'Spor', 'Tarihi', 'Trajedi']), select('Demografi', ['Tümü', 'Genç Erkek (Shounen)', 'Genç Kız (Shoujo)', 'Yetişkin Erkek (Seinen)', 'Yetişkin Kadın (Josei)', 'Çocuk (Kodomo)']) ] },
  { ext: 'ru/desu', name: 'Причал', lang: 'ru', warning: 'mixed', fields: [
    select('Сортировка', ['По добавлению', 'По алфавиту', 'По популярности', 'По обновлению'], 2), checks('Тип', ['Манга', 'Манхва', 'Маньхуа', 'Ваншот', 'Комикс']), checks('Статус', ['Выходит', 'Издано', 'Переводится', 'Завершено', 'Без 18+']),
    tris('Жанры', ['Боевые искусства', 'В цвете', 'Вампиры', 'Гарем', 'Детектив', 'Драма', 'Исекай', 'Комедия', 'Магия', 'Повседневность', 'Приключения', 'Романтика', 'Сёнен', 'Спорт', 'Ужасы', 'Фэнтези', 'Хентай', 'Школа', 'Экшен', 'Этти']) ] },
  { ext: 'zh/manhuagui', name: '港灣', lang: 'zh', warning: 'mixed', fields: [
    select('排序方式', ['人气最旺', '最新发布', '最新更新', '评分最高', '日排行', '周排行', '月排行', '总排行']), select('按地区', ['全部', '日本', '港台', '其它', '欧美', '内地', '韩国']), select('按剧情', ['全部', '热血', '冒险', '魔幻', '搞笑', '爱情', '科幻', '魔法', '武侠', '校园', '生活', '历史', '耽美', '百合', '后宫', '治愈', '美食', '悬疑', '恐怖', '四格']),
    select('按受众', ['全部', '少女', '少年', '青年', '儿童', '通用']), select('按年份', ['全部', '2025年', '2024年', '2023年', '2022年', '2021年', '2020年', '2019年', '2018年', '00年代', '90年代', '更早']), select('按字母', ['全部', 'A', 'B', 'C', 'D', 'X', 'Y', 'Z', '0-9']), select('按进度', ['全部', '连载', '完结']) ] },
  { ext: 'ja/comicfuz', name: '波止場', lang: 'ja', warning: 'safe', fields: [
    select('Tags', ['', '日曜日', 'オリジナル', 'グルメ', 'ギャグ・コメディ', '日常', '学園', 'SF・ファンタジー', '恋愛', '男性向け', '百合', 'スポーツ', '女性向け', 'バトル・アクション', 'ミステリー・サスペンス', '歴史・時代', '４コマ', '異世界', '読切']), line, header("Doesn't work with text search") ] },
  { ext: 'ko/blacktoon', name: '부두', lang: 'ko', warning: 'mixed', fields: [
    select('Order by', ['최신순', '인기순']), select('Status', ['All', '연재', '완결']), select('Publishing Day', ['', '월', '화', '수', '목', '금', '토', '일', '열흘']), tris('Tag', ['학원', '액션', 'SF', '스토리', '판타지', 'BL/백합', '개그/코미디', '연애/순정', '드라마', '로맨스', '스포츠', '일상', '성인', '무협', '소년', '기타']) ] },
  { ext: 'th/rankermanga', name: 'ท่าเรือ', lang: 'th', warning: 'mixed', fields: [select('Genre', GENRES)] },
  { ext: 'id/komiku', name: 'Dermaga', lang: 'id', warning: 'mixed', fields: [
    select('Tipe', ['Semua', 'Manga', 'Manhua', 'Manhwa']), select('Order', ['Chapter Terbaru', 'Komik Terbaru', 'Peringkat', 'Acak']), select('Genre 1', ['Semua', 'Action', 'Adventure', 'Comedy', 'Fantasy', 'Harem', 'Isekai', 'Romance', 'School life', 'Shotacon', 'Slice of Life']), select('Genre 2', ['Semua', 'Action', 'Adventure', 'Comedy', 'Fantasy', 'Harem', 'Isekai', 'Romance', 'School life', 'Shotacon', 'Slice of Life']), select('Status', ['Semua', 'Ongoing', 'Tamat']) ] },
];
