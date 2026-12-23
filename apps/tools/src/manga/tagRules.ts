// What a word in an extension's lists is, when the catalogue (tags.ts) has no word for it: a tag nobody told the app of
// yet, or an order, a state, a day, a year, a letter, a language, a country, a magazine, a team, a series' name, an
// advert, a button. Pure; used by tagLearn.ts. Written down from the filter lists of 979 extensions in 24 languages, but
// nothing here knows an extension: a repository added tomorrow is read by the same rules.
import { fold } from '../util/arNorm';
import type { EngineField } from './engine';
import { catalogueWords, isChildWord, knownWords } from './tagFind';
import { NAMES, TAGS, plain, tagById, wordKey } from './tags';

/* ---------- small dictionaries ---------- */
// One entry a word or a phrase, in its own spelling. Languages with spaces: found as whole words («hot» is not in «hotpants»),
// «word*» as a word's beginning; Chinese, Japanese, Korean, Thai: found anywhere. «=word»: only when it is all there is.
const TIGHT = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
interface Lexicon { whole: Set<string>; words: Set<string>; starts: string[]; inside: string[]; most: number }
function lexicon(...lists: string[]): Lexicon {
  const l: Lexicon = { whole: new Set(), words: new Set(), starts: [], inside: [], most: 1 };
  for (const raw of lists.join('|').split('|')) {
    const s = raw.trim(); const p = plain(s.replace(/^=|\*$/g, '')); if (!p) continue;
    if (s.startsWith('=')) l.whole.add(p.replace(/ /g, '')); else if (TIGHT.test(p)) l.inside.push(p.replace(/ /g, '')); else if (s.endsWith('*')) l.starts.push(p); else { l.words.add(p); l.most = Math.max(l.most, p.split(' ').length); }
  }
  return l;
}
const holds = (l: Lexicon, p: string): boolean => {
  const k = p.replace(/ /g, ''); if (l.whole.has(k)) return true; if (TIGHT.test(k) && l.inside.some((x) => k.includes(x))) return true;
  const w = p.split(' '); for (let i = 0; i < w.length; i++) { for (let n = 1; n <= l.most && i + n <= w.length; n++) if (l.words.has(n === 1 ? w[i] : w.slice(i, i + n).join(' '))) return true; if (l.starts.some((x) => w[i].startsWith(x))) return true; }
  return false;
};

const ORDER = lexicon(
  'sort|sorted|order|ordered|popular|popularity|popularidad|popularidade|populaire*|populer|populaer|popolar*|trending|trend|trends|tendencia*|tendance*|hot|hottest|top|best|newest|latest|recent|recently|recente*|reciente*|recent*|new|news|nuevo|nuevos|novo|novos|novas|novidade*|nouveau*|nouveaute*|nuovi|terbaru|yeni|update|updates|updated|updating|actualiz*|atualiz*|guncel*|diperbarui|views|viewed|most|visto|vistos|vista|vistas|relevance|relevant|random|rastgele|acak|aleatorio|aleatoire|alphabetical|alfabetico|ascending|descending|ascendente|descendente|=asc|=desc|favorites|favourites|favorito*|bookmarked|likes|liked|dilihat|rated|=rating|=score|=rank|ranking|ranked|arrivals|=highest|=lowest|=oldest|=last|a z|z a|0 9|phổ biến|mới nhất|mới cập nhật|cập nhật|ngẫu nhiên|lượt xem|xem nhiều|đánh giá|en cok|en yeni|gunun|popüler*|популярн*|новинк*|новые|новое|нові|рейтинг*|просмотр*|перегляд*|обновлен*|оновлен*|лучш*|случайн*|алфавит*|дата|سنة الإصدار|الأحدث|الأكثر|أحدث|شائع|رائج|الأعلى|تقييم|مشاهدة|ترتيب|عشوائي|جديد|حديثا',
  '排序|更新|最新|最近|热门|热度|人气|人氣|人気|高分|点击|收藏|推荐|推薦|随机|評価|评分|排行|榜|大家都在看|官方都在看|ランキング|新着|新作|急上昇|総合|おすすめ|オススメ|注目|定番|話題|閲覧|精选|=今日|ピックアップ|정렬|인기|최신|신작|랭킹|조회|업데이트|추천|ยอดนิยม|ล่าสุด|เรียง|แนะนำ|อัปเดต|อัพเดท|=ใหม่|มาใหม่',
);
const STATE = lexicon(
  'ongoing|on going|completed|complete|finished|hiatus|cancelled|canceled|dropped|discontinued|licensed|serialized|serialised|=serial|=serials|upcoming|publishing|published|released|releasing|announced|season|seasonal|en curso|en emision|concluido|finalizado|em andamento|em lancamento|lancamento|termine|en cours|devam ediyor|tamamlandi|tamamlanan|đang tiến hành|hoàn thành|tạm ngưng|завершен*|выходит|виходить|заморожен*|анонс|продолжается|триває|مستمر|مستمرة|مكتمل|مكتملة|متوقف|=short|=long|=end|=drop',
  '连载|連載|完结|完結|休載|打ち切り|已完|未完|全話|読切|よみきり|読み切り|発売|予約|続編|番外編|スピンオフ|=完|=終了|イッキ読み|연재|완결|휴재|จบแล้ว|ยังไม่จบ|ตอนเดียว',
);
const TIME = lexicon(
  'today|yesterday|daily|weekly|monthly|yearly|week|month|=day|=year|=years|hoy|semanal|mensal|mensual|diario|semana|quotidien|hebdomadaire|harian|mingguan|bulanan|gunluk|haftalik|aylik|hàng ngày|theo tuần|ежедневн*|еженедельн*|سنوي|شهري|أسبوعي|يومي|=ano|=anos|=siglo xix',
  '曜日|周一|周二|周三|周四|周五|周六|周日|星期|礼拜|요일|รายวัน|รายสัปดาห์|=月|=火|=水|=木|=金|=土|=日|=월|=화|=수|=목|=금|=토|=일|=一|=二|=三|=四|=五|=六|年代|毎日|今日|月間|週間|年間',
);
const SHOP = lexicon(
  'free|gratis|gratuit*|gratuito*|ucretsiz|miễn phí|бесплатн*|безкоштовн*|مجاني|مجانا|premium|vip|paid|sale|discount|exclusive|exclusives|exclusiv*|exclusif*|sponsored|advert*|ads|coupon|coupons|ticket|tickets|limited|verified|official|original|originals|originales|originais|originaux|orijinal|оригинал*|featured|editor|editors|staff|=pick|=picks|recommended|recommendation*|recomend*|recommand*|onerilen|đề cử|рекоменд*|must read|preview|trial|sample|app|apps|download|downloads|=dl|subscriber*|subscription|member|members|membership|private|patreon|onlyfans|fanbox|fantia|pixiv|tiktok|telegram|discord|facebook|twitter|instagram|youtube|kindle|e book|ebook|ebooks|bestseller|bestsellers|=light|casting|leaked|leak|leaks|=default|=winner|tie in|tie ins|celeb*|=event|=events|=sponsor|contest|=award|=awards|store|shop|merch|=project|=projects|=news|=blog|=quality|=live|=visualshock|tankoubon|tankobon|tankoubon|artbook|=selfies|=video|=videos|wallpaper*|=promo|=promocion',
  '無料|免费|付费|有料|期間限定|試し読み|広告|广告|セール|割引|チケット|限定|独占|独家|先行|配信|オリジナル|原创|新刊|重版|価格|大賞|新人|漫画賞|受賞|特集|キャンペーン|イベント|活动|公式|官方|アニメ化|映画化|ドラマ化|メディア化|メディアミックス|実写|ボイス|電子書籍|会員|会员|vip|志望|希望|投稿|デビュー|獲得|リバイバル|無断|サービス|特典|増刊|プレミア|壁纸|快讯|下载|周边|图集|画册|相册|画师|美图|图片|写真集|私房照|カレンダー|タレント|ライトノベル|殿堂|書き下ろし|関連本|=実用|=ホビー|アダルトマンガ|オトナコミック|オトナ向け|カルチャー|ハーレクイン|向けコミック|エンタメ|エンターテイメント|コンピュータ|コミックトレイル|=まんがホーム|マガジン|=mgp|=doelo|設定集|=メンズ|精品|무료|유료|독점|이벤트|오리지널|단행본|할인|스토어|ฟรี|โฆษณา|=単行本|=单行本',
);
const PRESS = lexicon(
  'magazine|magazines|scan|scans|scanlation*|scanlator*|scantrad|fansub*|translator*|translation*|translated|traduccion|traducido|traducao|traduzido|traduction|terjemahan|ceviri|cevirisi|turkce|перевод*|переклад*|=сингл|литрес|=аниме|аниме адаптация|tạp chí|serisi|dizisi|=одиночка|publisher*|editorial|editora|editoras|editeur*|penerbit|yayinevi|studio|studios|press|verlag|revista|revistas|edition|editions|edicao|edicion|version|versions|adaptation anime|fakku|toomics|toptoon|tappytoon|webtoons|mangatoon|smartoon|naver|kakao|lezhin|tapas|creators|creator|=team|=group|=groups|upscale|upscaled|remaster*|resolution|hd|hq|4k|raw|raws|mtl|=digital|=digital art|scanned|colou?red upscaled|gif|jpg|png|webp|=audio|=game|=games|=cg|truyện scan|=truyện|=truyện tranh|=truyen|en espanol|em portugues|sub espanol|vostfr|=vf|=bd|=rs',
  '雑誌|杂志|=誌|女性誌|男性誌|青年誌|少年誌|少女誌|文芸誌|マンガ誌|コミックス|文庫|新書|選書|出版|编辑|汉化|漢化|翻译|翻訳|生肉|熟肉|嵌字|扫图|日文|日语|日語|中文|汉语|漢語|英语|英語|英文|한글|=漫改|อ่านมังงะ|单行本|単行本|=なろう|=小説家になろう|誌|无修版|重制|高清|リマスター|=単話|まんがタイム|きらら|月刊|週刊|別冊|花とゆめ|掲載誌|掲載|=港台|=日韩|=欧美|=欧美漫画|번역|잡지|แปลไทย|การ์ตูน',
);
const BUTTON = lexicon(
  '=all|=any|=none|=no|=yes|=and|=or|=not|=na|=n a|=nil|=null|undefined|unknown|=other|=others|=otro|=otros|=outros|=autre|=autres|=diger|=lainnya|=khác|=прочее|=другое|=інше|misc*|varios|uncategori*|sem categoria|sin categoria|unsorted|unspecified|not specified|not set|no genre|genre*|genero*|gênero*|generi|=tur|=turler|tag|tags|categor*|kategori*|категори*|жанр*|тег|теги|thể loại|category|filter*|filtro*|filtre*|select*|selecione|seleccionar|seleccione|selecciona|seciniz|choose|pilih|chọn|выбер*|include*|exclude*|incluir|excluir|=match|=default|=test*|teste|test|testing|demo|=todo|tbd|tba|=true|=false|=on|=off|page|pages|chapter|chapters|capitulo*|chapitre*|bolum|chương|=volume|=volumes|=vol|title|titles|=titulo|keyword*|search|=language|=languages|=type|=types|=tipo|=format|=status|=collection|=collections|compilation|=character|=characters|personagen*|personaje*|=author|=authors|=autor|=autores|=artist|=artists|artist collection|=show all|=ver todo|todo tipo|set de imagenes|image sets|cg de artista|cg de juego|=novela visual|=екстра|=extra|категор*|=мальопис|=malyopys|=mini series|=mini serie|=story arc|=ficcao|=ficcion|=fiction|=conto|=cuento|=large scale|=with video|=dibujos|=gallerie|=multi work series|=act|=jubilee|=tribute|=classic|=own history|=nobl|=moli|=ave|=ativo|=passivo|=mediocre|=generico|=bizarro|=soft|=polar|=star|=yıldız|=kesitler|unrated|gogogo|=argos|sagrado imperio|=aa|one off books|all the way through|not applicable|no definida|no definido|=fkscan|album|albums|=series|=serie|=parody series|various|anthology series|=name|=info|=more|=next|=previous|=image|=images|image set|=pics|picture|pictures|=photo|=photos|=gallery|=galleries|=list|=menu|=home|=clear|=reset|=apply|=extra|=extras|=general|=normal|=plain|=standard|=special|=specials|=main|=one|=two|=variant set|=art|=movie|=movies|=tv|=film|series tv|movies tv|tv movies|=ver todos|=hepsi|=tumu|=todas|=ambos|=both|=mixed|جميع|كل|تصنيف|التصنيفات|غير معروف|أخرى|اختر|=فصل|=مانجا مانهوا',
  '全部|所有|不限|不明|未知|未分類|未分类|=其他|=其它|その他|指定なし|=なし|すべて|=無|=无|系列|=姐姐系|=大人系|=妹妹系|地带|地帶|选择|選択|选项|筛选|分类|分類|标签|题材|=ジャンル|カテゴリ|タグ|キーワード|一覧|作品|単位|検索|搜索|页|=綜合|=综合|=通用|=総合|=総集編|시리즈|=전체|=기타|장르|분류|태그|선택|ทั้งหมด|หมวดหมู่|ประเภท|อื่นๆ|=故事|=更多|=图片|=漫画|=漫畫|=动漫|=动画|=アニメ|=소설|=스토리|=만화|=일반|=非異世界|=長篇|=长篇|=短篇|=短編|=長編|=趣味|=ライブアクション|=全て|該当なし',
);
// (Names that stand among the genres of ordinary lists. Other series, people and characters are met in lists that hold
// little else, and those teach nothing: see `trust`.)
const SERIES = lexicon(
  'naruto|boruto|sasuke|sakura haruno|hinata|tsunade|pokemon|digimon|dragon ball|dbz|dragon quest|one piece|sonic|bleach|fairy tail|my hero academia|boku no hero|shingeki|attack on titan|kimetsu|demon slayer|jujutsu|chainsaw man|sword art|sao|evangelion|sailor moon|inuyasha|gintama|haikyuu|kuroko|hunter x hunter|death note|jojo|jojos|one punch|dandadan|spy x family|frieren|blue lock|touhou|vocaloid|hatsune|miku|kantai|kancolle|azur lane|blue archive|arknights|genshin|honkai|star rail|umamusume|uma musume|love live|idolmaster|fate|fgo|grand order|persona 5|final fantasy|zelda|mario|metroid|street fighter|king of fighters|league of legends|overwatch|resident evil|tomb raider|lara croft|minecraft|fortnite|undertale|five nights|fnaf|zootopia|frozen|disney|marvel|dc comics|avengers|spider man|spiderman|batman|superman|supergirl|harley quinn|x men|star wars|star trek|harry potter|ben 10|teen titans|kim possible|steven universe|adventure time|gravity falls|scooby doo|simpsons|family guy|futurama|south park|rick and morty|loud house|winx|total drama|my little pony|mlp|kamen rider|super sentai|saint seiya|doraemon|shin chan|gundam|high school dxd|to love ru|konosuba|re zero|overlord|nier|dead or alive|darkstalkers|queens blade|bible black|steins gate|chaos head|robotics notes|danganronpa|doki doki|hololive|nijisanji|yugioh|yu gi oh|beyblade|duel masters|x com|locofuria|milftoon*|shadbase|palcomix|dofantasy|fansadox|incognitymous|superheroine central|cummoner|rock cocks|verdinha|simpson|gofast|liexing|degeneratemc|ping ping jun|morocho hermoso|naver|kairos',
  '東方|艦隊|舰队|舰娘|碧蓝|碧藍|刀剑神域|魔法禁书|禁书目录|火影|海贼|海賊王|圣斗士|高达|初音|明日方舟|原神|崩坏|ポケモン|ベイブレード|デュエル マスターズ|ウマ娘|ラブライブ|ガンダム|コナン|ドラえもん|魔法少女まどか|ゆるキャン|金田一|グリム|ダンデライオン|圆神领域|秀吉|ราชันยมทูต|كايروز|圓神領域|진격|원피스|나루토',
);
/** Kin alone say nothing of a work («Brother», «Niece»): what they stand for has tags of its own. */
const KIN = lexicon('=brother|=brothers|=sister|=sisters|=daughter|=daughters|=son|=sons|=niece|=nephew|=uncle|=aunt|=aunty|=dad|=daddy|=father|=mom|=mommy|=mother|=mothers|=cousin|=grandmother|=granddaughter|=hermana|=hermano|=hija|=hijo|=madre|=padre|=tia|=tio|=prima|=avó|=mãe|=pai|=filha|=filho|=irmã|=irmão|=mère|=père|=soeur|=frère|=fille|=fils|=бабушка|=внучка|=дочь|=сын|=мать|=отец|=сестра|=брат|=тётя|=дядя|=племянница|=племянник|=кузина|=妹|=姉|=兄|=弟|=母|=父|=娘|=息子|=妹妹|=姐姐|=女儿|=儿子|=เมีย|=ซิสเตอร์');
/** For grown-ups, in words the catalogue has no tag for. */
const GROWN = lexicon(
  'sex|sexo|sexe|sexual*|seks*|секс*|sexy|porn*|порно*|xxx|hentai|erotic*|erotik*|érotique|erotico*|erotismo|эроти*|еротик*|nude*|naked|desnud*|pelad*|boob*|tits|tit|titt*|teton*|pechos|peitos|peitinhos|peitudas|seins|breast*|ass|asses|bigass|assjob|culo|culon*|bunda*|rabuda*|trasero*|booty|butt|butts|anal*|cock*|dick*|dildo*|penis*|pene|verga|pau|pica|pegging|pussy|vagin*|buceta*|boceta*|xoxota|coño|cum|cumshot*|camshot|creampie*|gangbang*|bukkake|blowjob*|handjob*|footjob*|titjob|paizuri|nipple*|areola*|futa|futas|futanari*|cunt*|slut*|whore*|puta|putas|bitch*|nympho*|ninfoman*|orgasm*|orgas*|squirt*|smegma|urinat*|piss*|milf*|gilf*|dilf*|dilfs|bdsm|bondage|spank*|dominat*|submiss*|domination|fetish*|fetich*|фетиш*|kink|kinks|kinky|incest*|necrophil*|bestial*|beastial*|zoofil*|zoophil*|bimbo*|inflation|breast expansion|ass expansion|glory hole|cuckold*|cuck|corno|cornudo*|ntr|netorare|ntl|swinger*|hardcore|softcore|escort*|stripper*|condom*|condon|preservativo|camisinha|vibrator*|toys|juguetes|lingerie|panties|pantyhose|bikini|biquini|swimsuit|thong|g string|fundoshi|corset|garter*|fishnet*|leotard|hotpants|bodysuit|shibari|rope|snuff|rape*|violacion|estupro|non con|noncon|dubcon|nonconsen*|molest*|chikan|груд*|большие попки|минет*|анал*|кунилингус|дилдо|изнасилован*|голы*|hidden sex|lactation|breastfeeding|impregnat*|penetrat*|penetrac*|fornic*|orgi*|threesome|foursome|lolipai|besos|asfixia|garganta profunda|deep throat|69|cameltoe|upskirt|x ray|selfcest|ryona|ballbusting|cbt|femdom|=dom|=sub|tentac*|тентакл*|yaoi hentai|smut|طيز|مؤخرة|بوسي|جنس|سكس|nsfw|r18|adult manga|hooker|mature women|curvy|busty|voluptuous|bbw|ugly bastard|blindfold|mind control|collar|leash|exhibition*|voyeur*|public use|stomach bulge|stomach deformation|double anal|stuck in wall|erotisme|eroge|eroges|саб дом|доминац*|подчинен*|кінк*|кинк*|вигодовуванн*|лактац*|cinsel*|tình dục|bunny girl|bloomers|bike shorts|sole male|sole female|males only|females only|huge penis|big balls|piercing',
  '巨乳|爆乳|貧乳|美乳|乳|性爱|性愛|性交|性器|性奴|おっぱい|エロ|えろ|アダルト|官能|オトナ|セックス|ナース服|人妻|不倫|寝取|催眠|調教|调教|凌辱|輪姦|痴漢|痴女|淫|肉慾|肉欲|肉感|美臀|丝袜|丁字裤|湿身|肚兜|裸|色情|情色|大尺度|风骚|诱惑|尤物|偷情|出轨|人间胸器|波涛|束缚|捆绑|sm|重口|少妇|熟女|黑肉|开车|激情|夜の女|エッチ|ちょいh|グラビア|ドS|フェチ|섹스|야한|노출|불륜|거유|성인|19금|นม|ข่มขืน|บังคับ|ลักหลับ|หนวด|เย็ด|ฮาร์ดคอร์',
);

// Languages, countries, days and months, as the system itself names them.
const LOCALES = 'en ar ja ko zh zh-Hant es pt fr de it ru uk tr id vi th pl'.split(' ');
const TONGUES = 'ar az bg bn ca cs da de el en es et fa fi fil fr he hi hr hu id it ja jv ka kk ko lt lv ml mn ms my ne nl no pl pt ro ru sk sl sq sr sv ta te th tl tr uk ur uz vi zh zh-Hans zh-Hant'.split(' ');
const LANDS = 'AR AT AU BE BR BY CA CH CL CN CO CU CZ DE DK EG ES FI FR GB GR HK HU ID IE IL IN IR IT JP KR KP MO MX MY NL NO NZ PE PH PL PT RO RU SA SE SG TH TR TW UA US VE VN ZA'.split(' ');
let systemWords: Set<string> | null = null;
function named(): Set<string> {
  if (systemWords) return systemWords; const out = new Set<string>(); const add = (s: string | undefined) => { const k = s ? wordKey(s) : ''; if (k) out.add(k); };
  for (const l of LOCALES) {
    try {
      const lang = new Intl.DisplayNames([l], { type: 'language' }), land = new Intl.DisplayNames([l], { type: 'region' });
      for (const x of TONGUES) add(lang.of(x)); for (const x of LANDS) add(land.of(x));
      for (const width of ['long', 'short'] as const) { const day = new Intl.DateTimeFormat(l, { weekday: width, timeZone: 'UTC' }), month = new Intl.DateTimeFormat(l, { month: width, timeZone: 'UTC' }); for (let i = 0; i < 12; i++) { if (i < 7) add(day.format(Date.UTC(2024, 0, 1 + i))); add(month.format(Date.UTC(2024, i, 1))); } }
    } catch { /* a system without that language */ }
  }
  for (const x of 'eng|esp|spa|jpn|kor|chn|cht|ptbr|vie|tha|asian|asia|asiatica|asiaticas|european|europe|europa|africa|african|american|america|latin|latina|latinas|latino|ebony|caucasian|usa|uk|korea|corea|coreia|kore|coreano|coreana|coreanas|japones|japonesa|chino|china|chinesa|brasil|brasileiro|brasileira|vietnam|thailand|taiwan|western|eastern|中国内地|内地|大陆|东亚|韩漫|日漫|国漫'.split('|')) add(x);
  return (systemWords = out);
}
/** Words that say nothing of their own beside a place, a tag or a name: «Asian Girls», «Yaoi Manga», «Ahri Hentai». */
const FILLER = new Set('girl|girls|boy|boys|women|woman|men|man|people|girl s|comic|comics|comix|manga|mangas|manhwa|manhwas|manhua|manhuas|webtoon|webtoons|toon|toons|cartoon|cartoons|doujin|doujins|doujinshi|hentai|hentais|porn|porno|porns|xxx|hq|hqs|quadrinho|quadrinhos|anime|animes|art|artwork|book|books|novel|series|story|stories|tipo|related|theme|themed|content|extreme|vietsub|sub|dub|dubbed|full|sin|censura|the|a|of|de|do|da|and|y|e|et|with|漫画|マンガ|まんが|コミック|만화|웹툰|动漫|系|向|向け|女性向け|男性向け|系列|类|もの|物|モノ'.split('|').map(plain));

/* ---------- a word, cleaned ---------- */
const KIND_OF_TAG = lexicon('=genre|=genres|=tag|=tags|=theme|=themes|=category|=content|=contents|=fetish|=female|=male|=mixed|=other|=misc|=f|=m|=x|=setting|=demographic|=ジャンル|=テーマ|=タグ|=属性|=女性|=男性|=女|=男|=混合|=标签|=题材|=장르|=태그|=género|=tema|=thème|=жанр|=тег');
export interface Cleaned { /** To be shown. */ name: string; key: string; /** The same thing in other words, as the source wrote them together. */ also: string[] }
/** A label without what is not its name: a count, a kind in front («female:…»), ornaments, a translation in brackets. Null:
 *  what stands in front says that it is no tag («artist:…»), or nothing is left. */
export function cleaned(label: string): Cleaned | null {
  let s = label.replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').normalize('NFKC').replace(/_/g, ' ');
  // (♀ and ♂ are the galleries' way to say whose tag it is.)
  s = s.replace(/[\p{Extended_Pictographic}\p{So}\p{Sk}\p{Cf}\p{Cc}♀♂]+/gu, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[#•·\-–—*»>«"“'\s]+(?=\p{L})/u, '').replace(/["”»\s]+$/, '').replace(/\s*[([]\s*[\d.,\s]+[kKmM]?\s*[)\]]$/, '').trim();
  const kind = /^([^:：]{1,24})\s*[:：]\s*(.+)$/.exec(s);
  if (kind) { if (!holds(KIND_OF_TAG, plain(kind[1]))) return null; s = kind[2].trim(); }
  const also: string[] = [];
  const inside = /^([^([【]{2,})\s*[([【]([^)\]】]+)[)\]】]$/.exec(s); if (inside) { s = inside[1].trim(); if (/\p{L}{2}/u.test(inside[2]) && script(inside[2]) !== script(s) && !catalogueWords(inside[2])) also.push(inside[2].trim()); }
  // («Inflation | Stomach Bulge»: two names of one thing. A slash may be anything.)
  const bar = s.split(/\s*[|｜]\s*/).filter(Boolean); if (bar.length > 1 && bar.length < 5) { s = bar[0]; also.push(...bar.slice(1)); }
  const key = tagKey(s); return key ? { name: s, key, also: also.filter((x) => tagKey(x)) } : null;
}
const script = (s: string): string => (/[\u0400-\u04ff]/.test(s) ? 'cyrl' : /[\u0600-\u06ff]/.test(s) ? 'arab' : /[\uac00-\ud7af]/.test(s) ? 'hang' : /[\u0e00-\u0e7f]/.test(s) ? 'thai' : /[\u3040-\u30ff\u3400-\u9fff]/.test(s) ? 'cjk' : 'latn');
/** What two spellings of one word share: accents, case, hyphens, spaces, a plural. */
export function tagKey(s: string): string {
  const p = plain(s).replace(/\bcolour/g, 'color').replace(/\bgrey\b/g, 'gray'); if (!/^[a-z0-9 ]+$/.test(p)) return p.replace(/ /g, '');
  return p.split(' ').map((w) => (w === 'series' ? 'serie' : w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && /[^su]s$/.test(w) ? w.slice(0, -1) : w)).join('');
}

/* ---------- a word that is a known one after all ---------- */
const near1 = (a: string, b: string): boolean => {
  if (a === b) return true; const n = a.length, m = b.length; if (Math.abs(n - m) > 1) return false; let i = 0; while (i < n && i < m && a[i] === b[i]) i++;
  const rest = (x: number, y: number) => a.slice(i + x) === b.slice(i + y);
  // (One letter in another's place is a word of its own too often in short ones: kimono and kemono, rating and racing.)
  return (n > 6 && rest(1, 1)) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
};
let shelf: Map<string, [string, readonly string[]][]> | null = null; let shelfOf = 0;
/** A slip of the pen («Tregédia», «Advneture») or a word cut short («Fantas»): one letter off, and only one known word is
 *  that near. Short words are too near to each other for that. */
function slip(key: string): readonly string[] | null {
  if (key.length < 5 || TIGHT.test(key)) return null; const all = knownWords();
  if (!shelf || shelfOf !== all.size) { shelf = new Map(); shelfOf = all.size; for (const [k, ids] of all) if (k.length > 4 && ids.length === 1 && !TIGHT.test(k)) { const l = shelf.get(k[0]); if (l) l.push([k, ids]); else shelf.set(k[0], [[k, ids]]); } }
  const hit = new Set<string>(); for (const [k, ids] of shelf.get(key[0]) ?? []) if ((key.length > 5 && near1(key, k)) || (k.length === 6 && key.length === 5 && k[0] === key[0] && k.at(-1) === key.at(-1) && near1(key, k)) || (k.startsWith(key) && k.length - key.length === 1)) hit.add(ids[0]);
  // («Hanga» is woodcuts, not «hangat»: a short word is not taken for one for adults.)
  return hit.size === 1 && !(key.length < 6 && [...hit].some((id) => tagById(id)?.adult)) ? [...hit] : null;
}
/** Known words side by side with nothing between them («Comedy Romance Slice Of Life»): each of them. */
function sideBySide(words: readonly string[]): readonly string[] | null {
  if (words.length < 2) return null; const all = knownWords(); const out: string[] = []; let parts = 0;
  const word = (k: string): readonly string[] | undefined => (k.length < 3 ? undefined : all.get(k) ?? (/^[a-z]{4,}$/.test(k) ? all.get(k.endsWith('s') ? k.slice(0, -1) : `${k}s`) : undefined));
  for (let i = 0; i < words.length;) { let got: readonly string[] | undefined, n = Math.min(4, words.length - i); for (; n > 0; n--) { got = word(words.slice(i, i + n).join('')); if (got?.length) break; } if (!got?.length) return null; out.push(...got); parts++; i += n; }
  // («Korean Comic» is a manhwa, not «another kind» as well.)
  const ids = [...new Set(out)]; return parts > 1 ? ids.filter((id) => (id !== 'type:rest' && id !== 'type:comic') || ids.length === 1) : null;
}
const sites = new Set<string>();
/** The name of an extension itself: a team or a site that stands among its own tags is none. The words (as wordKey) that
 *  are no tag from now on: what was judged before has only those to be thought about again. */
export function knowSite(name: string): string[] {
  const bare = plain(name).split(' ').filter((x) => !FILLER.has(x) && !/^(?:scans?|toons?|fansub|team|ch|net|com|org|raw|unoriginal|unofficial|read|online|site|web)$/.test(x)).join('');
  const fresh = [...new Set([wordKey(name), bare])].filter((k) => k.length > 3 && !sites.has(k) && !catalogueWords(k)?.length); for (const k of fresh) sites.add(k); return fresh;
}

/* ---------- a word, judged ---------- */
/** Shop slang for girls by the school they go to: no taste to be offered, whichever source has it. */
const SCHOOL_SLANG = /^(?:j[ksc]|ｊ[ｋｓｃ])$/i;
export type Not = 'child' | 'known' | 'odd' | 'number' | 'letter' | 'order' | 'state' | 'time' | 'place' | 'shop' | 'press' | 'button' | 'series' | 'name';
export type Judged = { not: Not; /** What of the catalogue it is after all: «Manga josei» is Josei. */ ids?: readonly string[] } | { tag: Cleaned };
const known = (s: string): readonly string[] | null => catalogueWords(s);
/** What a label is. Only a `tag` may be learned. */
export function judge(label: string): Judged {
  // (First, before anything else is thought about it.)
  if (isChildWord(label) || SCHOOL_SLANG.test(label.trim())) return { not: 'child' };
  const w = known(label); if (w) return { not: 'known', ids: w };
  const c = cleaned(label); if (!c) return { not: 'odd' };
  if ([c.name, ...c.also].some(isChildWord)) return { not: 'child' };
  // (A slogan may hold a known word and is none: «A special love! BL week».)
  if (/[<>{}$\\=@!?！？。…;]|\.\.|\.(?:com|net|org|xyz)\b|\/.*\/|https?|^[([+]/i.test(c.name) || /[a-z][A-Z]{1,2}[a-z]/.test(c.name.replace(/\b(?:Mc|Mac|De|La)(?=[A-Z])/g, ''))) return { not: 'odd' };
  for (const s of [c.name, ...c.also]) { const again = known(s); if (again?.length) return { not: 'known', ids: again }; }
  const p = plain(c.name), k = p.replace(/ /g, ''), words = p.split(' '), tight = TIGHT.test(k);
  if (!/\p{L}/u.test(k)) return { not: 'number' };
  if ((k.length < 2 && !/[\u3400-\u9fff]/.test(k)) || /^[ㄱ-ㅎ]$/.test(k)) return { not: 'letter' };
  if (/\d{2}|^\d+ |第\d|\d$|\d+[%+]|\+\d/.test(p) || /[+]\s*\d|\d\s*[+]/.test(c.name)) return { not: 'number' };
  // («Law · Statutes»: a bookshop's shelf.)
  if ((c.name.match(/[・/,、&+･]/g) ?? []).length > (tight ? 0 : 1) && !/^[^/]+ \/ [^/]+$/.test(c.name)) return { not: 'odd' };
  if (tight ? k.length > 14 : words.length > 5 || k.length > 32) return { not: 'odd' };
  if (named().has(k)) return { not: 'place' };
  if (sites.has(k)) return { not: 'press' };
  if (holds(KIN, p)) return { not: 'name' };
  // (Whatever is left beside words that say nothing: a known tag is that tag; a name or a place is none.)
  if (tight) { const bare = c.name.replace(/^(?:女性向け?|男性向け?|大人の)/, '').replace(/(?:漫[画畫]|マンガ|まんが|コミック|만화|웹툰|もの|モノ|系)$/, ''); const got = bare !== c.name && bare ? known(bare) : null; if (got?.length) return { not: 'known', ids: got }; }
  const rest = words.filter((x) => !FILLER.has(x));
  if (!rest.length) return { not: 'button' };
  if (rest.length < words.length) {
    const bare = rest.join(' '); const got = known(bare); if (got?.length) return { not: 'known', ids: got };
    if (rest.every((x) => named().has(x))) return { not: 'place' };
    if (/\b(?:comics?|comix|hentais?|porno?s?|xxx|mangas?|manhwas?|manhuas?|webtoons?|toons?|cartoons?|doujin(?:shi|s)?|hqs?|quadrinhos|animes?)\b/.test(p)) return { not: 'name' };
  }
  for (const [not, l] of [['button', BUTTON], ['order', ORDER], ['state', STATE], ['time', TIME], ['shop', SHOP], ['press', PRESS], ['series', SERIES]] as const) if (holds(l, p)) return { not };
  const near = slip(k) ?? sideBySide(words); if (near) return near.some((id) => tagById(id)?.young === 'never') ? { not: 'child' } : { not: 'known', ids: near };
  return { tag: c };
}

/* ---------- 18+ ---------- */
let adultWords: Lexicon | null = null;
/** Whether the catalogue says that a word is for adults: it names, somewhere in it, a tag that is. (A tag is for adults as
 *  well when only sources for adults have it: that is counted in tagLearn.ts.) */
export function saysAdult(name: string): boolean {
  adultWords ??= lexicon(TAGS.filter((x) => x.adult).flatMap((x) => [...(NAMES.get(x.id) ?? [])]).filter((n) => wordKey(n).length > 1).join('|'));
  const p = plain(name); return holds(adultWords, p) || holds(GROWN, p);
}

const SCHOOLISH = lexicon('prima|primas|primo|primos|primaria|primario|primaire|primary|irmazinha|filhinh*|garotinha*|menininha*|hermanita|school*|schul*|escol*|colegi*|college girl*|lycee*|ecole*|scol*|okul*|школ*|pupil|student*|estudiante*|estudante*|étudiant*|young*|youth*|joven*|jovem|jovens|jeune*|молод*|smol|petite|small girl*|chibi|baby*|bebe*|طالب|مدرسة|مدرسي', '学校|学园|学園|學園|學校|校园|校園|校服|制服|体操服|ランドセル|同級|学生|學生|少年|少女|학교|학생|교복|소녀|소년|นักเรียน|โรงเรียน|ม.ปลาย');
/** Words of a school or of youth: beside a tag for adults they are not learned, whatever they may be meant to say. The
 *  catalogue's own list of words about children is asked first; this one only errs on the careful side. */
export const nearChildren = (name: string): boolean => holds(SCHOOLISH, plain(name));

/* ---------- a list ---------- */
const TAG_LIST = /genre|genero|gênero|género|\btags?\b|theme|\btema|tematic|thematique|categor|kategor|\btur(?:ler)?\b|etiket|etiquet|topic|plot|trope|fetish|kinks?\b|genere|gatunk|gatunek|жанр|тег|тэг|тема|категор|ジャンル|タグ|テーマ|カテゴリ|キーワード|题材|題材|分类|分類|标签|標籤|剧情|劇情|主题|主題|类型|類型|장르|태그|키워드|분류|thể loại|the loai|หมวด|แนว|ประเภท|แท็ก|تصنيف|النوع|انواع|وسوم|شانر/;
const OTHER_LIST = /\bsort|order|orden|ordem|\btri\b|trier|urut|siral|sắp xếp|sap xep|เรียง|сортир|сортув|ترتيب|排序|並び|並べ|정렬|status|estado|statut|situa[cç]|durum|trạng thái|tình trạng|สถานะ|статус|الحالة|状态|狀態|状態|进度|進度|상태|\byears?\b|\bano\b|\baño|annee|année|\byil|nam phat|năm|год\b|рік|年份|年代|發表|発表年|연도|سنة|letter|letra|lettre|alphabet|alfab|字母|starts with|초성|langu|idioma|langue|\bdil\b|bahasa|ngôn ngữ|язык|мова|语言|語言|言語|언어|اللغة|countr|pais\b|país|pays\b|quốc gia|quoc gia|страна|країна|region|origin|origen|地区|地區|国家|국가|지역|artist|artista|author|autor|auteur|penulis|yazar|tác giả|автор|художник|作者|作家|著者|作画|작가|المؤلف|الرسام|circle|サークル|社團|社团|\bgroup\b|scanlat|translat|fansub|publisher|editora|editorial|editeur|éditeur|出版|magazine|serializ|雑誌|掲載|杂志|parod|\bseries\b|character|personag|personaj|キャラ|platform|플랫폼|studio|\bsite\b|website|\bidols?\b|model|\bday\b|요일|曜日|星期|weekday|chapters?\b|capitulos|chương|章节|话数|話数|화수|length|rating|classifica|rate\b|\bage\b|độ tuổi|возраст|年龄|年齢|연령|mode\b|method|operator|match\b|inclusion|exclusion|condition|search (?:by|in|mode)|검색 대상|period|ranking|ランキング|listing|section|collection|resolution|quality/;
/** What a filter's own name says of its words. */
export function aboutList(name: string): 'tags' | 'other' | 'open' { const l = name.normalize('NFC').toLowerCase(), f = fold(name); const has = (re: RegExp) => re.test(l) || re.test(f); return has(OTHER_LIST) ? 'other' : has(TAG_LIST) ? 'tags' : 'open'; }

export interface WordList { name: string; words: string[] }
/** Every list of words among a source's filters: a choice, a group of boxes, boxes that stand by themselves. */
export function listsOf(fields: readonly EngineField[]): WordList[] {
  const out: WordList[] = [];
  const walk = (list: readonly EngineField[], name: string): void => {
    let head = name, own: string[] = []; const close = () => { if (own.length > 1) out.push({ name: head, words: own }); own = []; };
    for (const f of list) {
      if (f.kind === 'header') { close(); head = f.name.length < 40 ? f.name : name; }
      else if (f.kind === 'check' || f.kind === 'tri') own.push(f.name);
      else if (f.kind === 'select') out.push({ name: f.name || head, words: f.values });
      else if (f.kind === 'group') walk(f.fields, f.name || head);
    }
    close();
  };
  walk(fields, ''); return out;
}
export interface ReadList { /** Its unknown words may be offered at once; else they only count once another list has them too. */ tidy: boolean; /** It sorts works for adults, whatever its source is said to be. */ grown: boolean; tags: { label: string; c: Cleaned }[] }
/** The unknown words of one list that look like tags; null when it is not a list of tags. */
export function readList(l: WordList): ReadList | null {
  const about = aboutList(l.name); if (about === 'other') return null;
  let have = 0, off = 0, sexual = 0; const tags: ReadList['tags'] = []; const seen = new Set<string>();
  for (const label of l.words) {
    if (seen.has(label)) continue; seen.add(label); const j = judge(label);
    if ('tag' in j) tags.push({ label, c: j.tag }); else if (j.ids?.some((id) => !id.includes(':'))) { have++; if (j.ids.some((id) => tagById(id)?.adult && tagById(id)?.cat === 'Sexual Content')) sexual++; } else if (!['button', 'known', 'child'].includes(j.not)) off++;
  }
  const all = have + off + tags.length; if (have < (about === 'tags' ? 2 : 4) || have / all < (about === 'tags' ? 0.08 : 0.25)) return null;
  // (One or two such words stand in many an ordinary list.)
  return { tidy: trust(have, off, tags.length, about === 'tags'), grown: sexual > 2, tags };
}
/** Lists of genres hold mostly known ones; a cloud of everything its visitors ever typed does not, and the longer a list
 *  is the more of it must be known (534 «tags» of one gallery: 253 of them series, artists and slips of the pen). */
export const trust = (have: number, off: number, fresh: number, named: boolean): boolean => { const all = have + off + fresh; return have >= 4 && have / all >= (named ? 0.3 : 0.45) && (fresh <= 12 || fresh / all < 0.33); };
