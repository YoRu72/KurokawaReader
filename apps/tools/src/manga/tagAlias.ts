// The words other sources use for the tags of tags.ts, in whatever language they are written: «Artes Marciales», «Dövüş
// Sanatları», «боевые искусства» = Martial Arts. Read from the filter lists of 477 extensions: every word at least three of
// them use has been decided on — a tag, a type, a state, an age rating, or «-», which is no tag at all («All», «Other»).
// Accents, case, hyphens, spaces and a plural's s make no difference (tags.ts wordKey), so each word stands here once; a
// name the tag already has in tagNames.ts does not. a+b: the word means both. Fetched only when the first word is looked up.
export const TAG_ALIASES = `
-|all|todos|todas|tous|semua|semua genre|tümü|hepsi|tất cả|any|any type|none|all genres|all types|all themes|tüm türler|todos os gêneros|todos los géneros|ทั้งหมด|الكل|كل التصنيفات|全部|すべて|전체|unknown|misc|miscellaneous|raw|anime|animated|animación|live action|realidad|pulp|personal|user created|exclusive|new|updating|hidden|project|reverse|en|extra|drop|old man|おじさん|大叔|아저씨|纯爱|mother|madre|sister|aunt|cousin|siblings
action|acción|ação|aksiyon|aksi|azione|боевик|экшен|экшн|бойовик|екшн|hành động|แอ็คชั่น|แอคชั่น|acció|热血|action alt
adventure|aventura|aventure|macera|petualangan|avventura|приключения|пригоди|phiêu lưu|ผจญภัย|冒険|冒険もの|مغامرات
action+adventure|action & adventure|アクション・アドベンチャー
boys-love|びーえる|yaoi|shounen ai|shonen ai|boy love|soft yaoi|soft bl|bl soft|yaoi bl|bl boy love|manhwa bl|manhua bl|manga bl|anime bl|amor entre chicos|amor entre nois|яой|сёнэн-ай|шьонен-ай|đam mỹ|dam my|วาย|yaoi มังงะวาย|やおい|少年愛|メンズラブ|bl漫画|حب الأولاد|حب بين الفتيان|bara|бара
girls-love|ゆり|yuri|gl|shoujo ai|shojo ai|girl love|soft yuri|yuri soft|gl girl love|amor entre chicas|amor entre garotas|amor entre noies|kız aşkı|юри|юрі|сёдзё-ай|шьоджьо-ай|ยูริ|少女愛|ガールズラブ|gl百合|بين الفتيات
comedy|comedia|comédie|komedi|commedia|комедия|комедія|юмор|элементы юмора|humor|humour|hài hước|ตลก|คอมเมดี้|comico|كوميدي|搞笑|欢乐向|お笑い|ユーモア|لطيف ومضحك
comedy+romance|romcom|ラブコメ|ラブコメディ|러브코미디|로맨틱코미디
crime|crimen|suç|crime fiction|裏社会
drama|drame|dram|drammatico|драма|telenovela|ดราม่า|ヒューマンドラマ|人間ドラマ|dark drama|正剧
fantasy|fantasía|fantastik|fantezi|fantazi|fantasi|fantastique|fantaisie|фэнтези|фентезі|героическое фэнтези|героїчне фентезі|giả tưởng|แฟนตาซี|high fantasy|魔幻|فانتازي|خيال|خيالي|剣と魔法
sci-fi+fantasy|SF・ファンタジー|sf fantasy
historical|れきし|historico|historique|historia|history|tarihi|tarihsel|tarih|storico|històric|исторический|история|історія|исторя|cổ đại|cổ trang|historical fiction|歴史的|時代物|時代劇|歴史・時代|歴史・時代劇|시대극|사극|시대|ย้อนยุค|古风|古代|قديم|تاريخ
horror|terror|korku|horreur|ужасы|хоррор|жахи|kinh dị|สยองขวัญ|공포|terror psicológico|مرعب
isekai|いせかい|исекай|исэкай|ісекай|другой мир|ต่างโลก|アナザーワールド|オルタナティブワールド|another world|different world|alternative world|otro mundo|عالم آخر|إيسكاي
isekai+reincarnation|異世界・転生
magical-girls|まほうしょうじょ|mahou shoujo|majokko|chicas mágicas|garotas mágicas|noies màgiques|büyülü kızlar|sihirli kız|махо-сёдзё|девочки-волшебницы|махо-шьоджьо|魔女っ子|فتاة ساحرة|فتيات سحريات
mecha|меха|meka|機戰|ロボットもの
medical|medicina|médico|medicine|tıbbi|medikal|tıp|медицина|医学|doctor|doktor|hospital|병원
mystery|misterio|mystère|mistero|gizem|misteri|mysteri|мистика ужасов|huyền bí|ลึกลับ|추리/미스터리|神秘|غامض
mystery+suspense|サスペンス・ミステリー|ミステリー・サスペンス
philosophical|philosophy|filosófico|felsefi|философия|філософія
psychological|psicológico|psikolojik|psychologique|psicologia|psychologie|psikoloji|психология|психологическое|психологія|tâm lý|จิตวิทยา|psicològic|心理的|سيكولوجي
psychological+thriller|psychological thriller
romance|れんあい|ラブ|romantik|romantizm|romántico|romantis|romantique|романтика|sentimentale|ngôn tình|tình cảm|lãng mạn|โรแมนติก|โรแมนซ์|amour|amor|love|ロマンス|ラブロマンス|爱情|浪漫|연애|연애/순정|로맨스판타지|رومانسي|رومنسي|حب
sci-fi|science fiction|ciencia ficción|ficção científica|bilim kurgu|fantascienza|фантастика|научная фантастика|наукова фантастика|khoa học viễn tưởng|ไซไฟ|ciència-ficció|サイエンスフィクション|空想科学
slice-of-life|にちじょう|vida cotidiana|vida quotidiana|recuentos de la vida|cosas de la vida|fatias da vida|cotidiano|tranche de vie|tranches de vie|günlük yaşam|gündelik yaşam|günlük hayat|yaşamdan kesitler|hayattan kesitler|повседневность|повсякденність|đời thường|ชีวิตประจําวัน|daily life|real life|人生のひとこま|くらし・生活|日常系|生活|일상+치유|شريحة من الحياة|يوميات|quotidiano|keseharian
sports|deporte|esporte|spor|спорт|спокон|thể thao|กีฬา|竞技|体育|竞技体育|스포츠물|رياضي|olahraga
superhero|superhéroe|super-herói|superkahraman|супергерои|ヒーロー|بطل خارق|süper kahramanlar
thriller|gerilim|триллер|трилер|suspenso thriller|ระทึกขวัญ|suspense & thriller|ハラハラ|إثارة
tragedy|tragedia|tragédie|trajedi|tragique|tragico|трагедия|трагедія|โศกนาฏกรรม|ngược|تراجيدي|تراجيديا
wuxia|уся|武術小説|kiếm hiệp|กําลังภายใน|จอมยุทธ์|무협/사극|فنون الصين
ecchi|этти|еччі|ลามก|お色気|ちょっとH|fanservice|suggestive content|إتشي
mature|maduro|olgun|maturo|зрелое|成熟した|ناضج|17
smut|ผู้ใหญ่ smut|lemon|高H
adult|adulto|adulte|adulti|yetişkin|эротика|для взрослых|еротика|+18|18 плюс|19+|r18|18禁|ผู้ใหญ่|nsfw|adult 18+|อีโรติก|大人|オトナ|오토나|성인웹툰|성인만화|راشد|للكبار|للكبار +18|限制级
hentai|хентай|pornhwa|hardcore|h-manga|manga h|manhwa hentai|manhwa +19|comics porno|禁漫|hanime|h漫|エロ|에로|هينتاي
aliens|extraterrestre|alienígenas|uzaylı|uzaylılar|宇宙人もの|فضائيون|فضائيين
animals|animales|animais|hayvanlar|hayvan|animaux|животные|тварини|動物もの|حيوان
pets+animals|動物・ペット
cooking|りょうり|cocina|culinária|cozinha|cuisine|gourmet|food|gastronomia|yemek|aşçılık|кулинария|гурман|nấu ăn|グルメ|グルメ・料理|食べ物|먹방|요리/음식|comida|makanan|memasak|طهي|طعام
crossdressing|crossdress|crossdresser|travestismo|transformisme|переодевание|女装|男装|ارتداء ملابس الجنس الآخر
delinquents|delincuente juvenil|delinquentes|delinqüència|serseriler|хулиганы|yankii|ヤンキー|アングラ・ヤンキー|زعران|جانحون
demons|demonio|şeytan|şeytani|демоны|iblis|ปีศาจ|魔物・悪魔|شيطان|demoni
genderswap|gender bender|gender bending|género bender|troca de gênero|cambio de género|gender change|magical sex shift|cinsiyet değişimi|canvi de gènere màgic|гендерная интрига|зміна статі|สลับเพศ|ジェンダーベンダー|TS|性轉|تبديل الجنس|تغيير الجنس
ghosts|fantasma|fantôme|hayalet|hayaletler|призраки|心霊|鬼|شبح
gyaru|gal|kogal|гяру|สาวเกล|تشيارو
harem|harén|гарем|ฮาเร็ม|hậu cung|女性向けハーレム|حريمي
incest|incesto|inceste|ensest|инцест|loạn luân|mother and daughter|brocon|siscon|brocon siscon|근친상간|إينسست|زنا المحارم
loli|lolicon|lolikon|toddlercon|лоли|лоликон|โลลิ|ロリコン|ロリータ|로리콘|لوليكون
mafia|mafya|мафия|hắc bang|裏社会・アングラ|アングラ・裏社会|黑道|조폭|gangster
magic|magia|magie|büyü|sihir|магия|phép thuật|magical|magi|เวทมนตร์|سحري
mahjong|маджонг|麻雀もの|ماجونغ
martial-arts|ぶじゅつ|artes marciales|artes marciais|arts martiaux|art martiaux|arti marziali|arts marcials|dövüş sanatları|боевые искусства|бойові мистецтва|võ thuật|martial|แนวต่อสู้|武道|格闘|بنون قتالية|فنون قتال|seni bela diri|beladiri
military|militar|militares|militer|askeri|военный|военное|армия|quân đội|軍隊|军旅|جيشي|حربي
monster-girls|chicas monstruo|garota monstro|garotas monstro|canavar kızlar|девушки-монстры|monsters girls|demon girl|สาวมอนสเตอร์|魔物っ娘|فتاة وحش
monsters|monstruo|monstro|monstre|canavar|canavarlar|монстры|creature|yaratık|魔物|quái vật
music|música|müzik|musique|музыка|musical|musik|音楽もの|âm nhạc
ninja|ниндзя|นินจา|くノ一
office-workers|office|oficina|escritório|bureau|salaryman|coworkers|trabalhadores de escritório|офисные работники|ออฟฟิศ|サラリーマン|社畜|オフィス|ofis|مكتب|موظفون
police|policía|policial|policiaco|policier|polis|polisiye|полиция|cảnh sát|ตํารวจ|警察もの|شرطي
post-apocalyptic|apocalíptico|apocalypse|apocalipse|apocalyptic|post apocalíptico|pos-apocalíptico|постапокалиптика|постапокалипсис|постапокаліпсис|апокаліпсис|апокалиптический|kıyamet|kıyamet sonrası|終末|世紀末|末日|نهاية العالم|ما بعد الكارثة
reincarnation|てんせい|reencarnación|reencarnação|reenkarnasyon|reankarnasyon|reenkarne|reinkarnasi|reencarnació|реинкарнация|перерождение|chuyển sinh|เกิดใหม่|tensei|reborn|rebirth|mc rebirth|second life|vida pasadas|전생|إعادة إحياء|إعادة تجسد|تجسيد|転生もの
reverse-harem|harem inverso|harém reverso|harem invers|ters harem|обратный гарем|зворотній гарем|逆ハー|حريم عكسي
samurai|samuray|самурай|самурайский боевик|剣豪|時代剣劇
school-life|がくえん|school|vida escolar|escolar|escolares|escuela|escola|colegial|okul|okul hayatı|vie scolaire|scolastico|школа|школьная жизнь|học đường|ชีวิตในโรงเรียน|vida de escuela|high school|старшая школа|学校生活|学校|学園・青春|青春・学園|青春|학교|مدرسي|مدرسية|مدرسة|sekolah
shota|shotacon|shotakon|straight shota|сетакон|шота|โชตะ|ショタコン|쇼타콘|شوتاكون
supernatural|ちょうじょう|sobrenatural|surnaturel|soprannaturale|doğaüstü|supranatural|сверхъестественное|надприродне|мистика|містика|siêu nhiên|linh dị|เหนือธรรมชาติ|สิ่งเหนือธรรมชาติ|超自然的|超自然的な|超常的|神鬼|灵异|spiritual|occult|ocultismo|オカルト|خارق للطبيعة|خارق|ما وراء الطبيعة
survival|supervivencia|sobrevivência|survie|hayatta kalma|выживание|виживання|sinh tồn|死闘|生き残り|نجاة|بقاء
time-travel|viaje en el tiempo|viagem no tempo|voyage temporel|zaman yolculuğu|zamanda yolculuk|viatges en el temps|путешествие во времени|volta no tempo|time manipulation|タイムスリップ|タイムリープ|시간 이동|زمكاني|زمانكاني|perjalanan waktu
traditional-games|juegos tradicionales|jogos tradicionais|geleneksel oyunlar|头脑游戏|ألعاب شعبية
vampires|きゅうけつき|vampiro|vampir|vampirler|вампиры|вампіри|huyết tộc|ヴァンパイア|バンパイア|흡혈귀|مصاص دماء|مصاصي دماء
video-games|videojuegos|jogos de vídeo|video oyunları|videojocs|game|gaming|gamers|juego|jogo|oyun|jeux vidéo|игра|игры|ігри|видеоигры|геймеры|võng du|เกมออนไลน์|游戏|ألعاب|لعبة|permainan
villainess|あくやくれいじょう|villana|vilã|villainesses|villianes|злодейка|ác nữ|悪女|악녀|شريرة نبيلة
virtual-reality|realidad virtual|realidade virtual|réalité virtuelle|sanal gerçeklik|vr|виртуальная реальность|virtual world|virtuel world|mundo virtual|VRMMO|虚拟网游
zombies|zombi|zumbi|zombiler|зомби|ซอมบี้|丧尸|موتى أحياء
4-koma|yonkoma|4コマ漫画|4コママンガ|四コマ|ёнкома|йонкома|tirinhas|tira cómica|四格漫画|네컷만화|يونكوما
adaptation|adaptación|adaptação|adaptasyon|uyarlama|novel adaptation|game adaptation|based on a novel|based on another work|adaptación de novela|basada en novela|メディア化|アニメ化|ドラマ化|実写化|映画化|애니화|소설원작|made into anime|actualmente en anime|اقتباس|مقتبسة
anthology|antología|antoloji|антология|антологія|сборник|collection of stories|短編集|オムニバス|recopilación|أنطولوجيا|مجموعة قصص
award-winning|premiado|contest winning|ödüllü|de prestigi|漫画賞|受賞|حاصل على جوائز|获奖
doujinshi|doujin|dojin|додзинси|доджінші|fanmade|fanfic|фанфик|โดจิน|同人|二次创作|دوجين|دوجنشي|فن معجبين
fan-colored|fan coloured|hayran renklendirmesi|colorizado por fãs|coloreado por fans
full-color|full colour|full collor|a color|colorido|todo color|tam renkli|truyện màu|в цвете|en couleur|ภาพสี|カラー|オールカラー|彩色|올컬러|ملون|ملونة
long-strip|tira larga|tira longa|uzun şerit|타테요미|縦スクロール|タテ読み|타테|长条漫|japanese webtoons|вебтун|เว็บตูน|웹툰물|縦読みマンガ|webtoon漫画|ويبتونز
official-colored|official coloured|colorido oficial|color oficial|resmi renkli|官方彩色|公式カラー|ملون رسميًا
oneshot|single chapter|tek bölüm|ваншот|yomikiri|histoires courtes|historias cortas|historia corta|short story|short|短篇|短編|読切|ワンショット|มังงะสั้น|단편만화|ون شوت|وان شوت|قصة قصيرة
self-published|autopublicado|bağımsız yayın|indie|同人出版|مستقل
web-comic|web manga|вебкомикс|вебкомікс|веб|ウェブ漫画|web漫画|网漫|كوميك ويب|وب كوميك
novel|novela|roman|light novel|web novel|ligth novel|novela gráfica ligera|original novel|novela ligera|小说改编|ライトノベル|ラノベ|轻小说|라노벨|웹소설|รายการนิยาย|روايات|رواية خفيفة|رواية ويب|ранобэ|новелла
artbook|artist cg|game cg|image set|арт|イラスト集|写真集|イラスト|画册|art collection|كتاب فني
gore|guro|gorre|sangre|bloody|blood|kan|sang i fetge|кровь|гуро|vahşet|kan, vahşet|グロテスク|残酷|猎奇血腥|دموي|دماء
sexual-violence|sexual abuse|rape|violación|estupro|violência sexual|cinsel şiddet|forced|изнасилование|強姦|强奸|強暴|レイプ|강간|اغتصاب
shounen|shonen|shounen b|сёнэн|сёнен|шьонен|โชเน็น|少年マンガ|少年漫画|少年向|少年向け|소년만화|شونن
shoujo|shojo|shoujo g|сёдзё|шьоджьо|shouju|โชโจ|少女マンガ|少女漫画|少女向|소녀|순정만화|شوجوو
seinen|seinen m|seinin|сэйнэн|сейнен|сейнін|เซ็นเน็น|เซเน็น|青年マンガ|青年漫画|男性向け|青年向|男性|청년만화|سينن
josei|josei w|josie|дзёсэй|дзёсей|джьосей|ladies|leading ladies|โจเซย์|女性マンガ|女性向け|じょうせい|女性漫画|レディース|大人女性|جوسي
kids|kodomo|kodomomuke|кодомо|кодомомуке|niños|crianças|children|infantil|enfants|детское|для дітей|thiếu nhi|çocuk|児童書|キッズ|아동|أطفال|للصغار|anak-anak
murim|мурим|murim manhwa|giang hồ|江湖|jianghu|무림물|موريمي
cultivation|cultivo|cultivación|cultivación cultivo|cultivação|culitvation|культивация|tu tiên|tu chân|修仙|修炼|زراعة روحية|كالتيفيشن
xianxia|сянься|tiên hiệp|仙侠修真|神仙|السيانشيا
xuanhuan|huyền huyễn|сюаньхуань|щанься|oriental fantasy|eastern fantasy|fantasía oriental|东方玄幻
system|sistema|sistem|système|система|hệ thống|แนวระบบ|ระบบ|sistema de jogo|sistema de niveles|game system|leveling|level up|levelling|seviye atlama|gamelit|litrpg|литрпг|литrpg|игровые элементы|game elements|系统流|상태창|النظام
regression|regresión|regression manhwa|regressão|gerileme|регрессия|regressor|trọng sinh|重生|회귀물|другой шанс|another chance|retorno al pasado|cin-serisi geri dönüş|عودة إلى الماضي|رجوع بالزمن
returner|retorno|retornado|return|geri dönen|geri dönüş|귀환|returnee
transmigration|transmigración|trasmigración|transmigração|xuyên không|xuyên nhanh|попаданцы|попаданец|possession|posesión|빙의물|快穿|انتقال بين العوالم|حلول الروح
revenge|ふくしゅう|venganza|vingança|vengeance|revanche|vendetta|intikam|месть|помста|báo thù|ล้างแค้น|balas dendam|復讐劇|复仇流|ثأر
super-power|superpoderes|superpoder|poderes|pouvoir|super güç|süper güçler|super pouvoirs|супер сила|суперспособности|abilities|ability|habilidades|siêu năng lực|特殊能力|异能|이능력|قوة خارقة|قوى|قدرات
overpowered|op|overpower|overpowered mc|çok güçlü|aşırı güçlü|всесильный главный герой|unlimited|無双|チート|cheat|munchkin|无敌流|최강자|بطل قوي
dungeons|mazmorra|masmorra|zindan|zindanlar|donjon|подземелье|подземелья|hầm ngục|ダンジョンもの|迷宫|زنزانة|دانجن
tower|torre|kule|tour|башня|tháp|塔登り
necromancer|necromante|nécromancie|necromancia|necromancy|nekromancer|некромант|死霊術師|亡灵法师|نيكرومانسر
genius|genio|dahi|génie|genius mc|dahi mc|protagonista gênio|умный главный герой|thiên tài|deha|天才主角|عباقرة|ذكي
villain|vilão|villano|злодей|phản diện|悪党|反派主角|أشرار
death-game|juego mortal|jogo mortal|high stakes game|joc d'alt risc|teskin ölüm oyunu|игра на выживание|無限流|ألعاب الموت
strategy-game|estrategia|strategy|joc d'estratègia|頭脳戦|頭脳ゲーム|استراتيجية
amnesia|амнезия|mất trí nhớ|記憶喪失もの|失忆梗|ذاكرة مفقودة
conspiracy|conspiración|conspiração|заговор|âm mưu|陰謀論|مؤامرات
curses|maldición|maldição|lanet|проклятие|проклятия|呪術|诅咒之力|لعنة
bodyswap|body swapping|troca de corpos|cambio de cuerpo|обмен телами|hoán đổi cơ thể|身体互换|تبديل الأجساد
love-triangle|triángulo amoroso|triangle amoureux|love polygon|polígono amoroso|polígon amorós|aşk üçgeni|любовный треугольник|tình tay ba|cinta segitiga|三角恋爱
childhood-friends|amigos de infancia|amiga de la infancia|çocukluk aşkı|друзья детства|thanh mai trúc mã|幼馴染|幼馴染み|幼驯染|حب الطفولة
cohabitation|cohabitación|relación por convivencia|roommates|sống chung|сожительство|同棲|ルームメイト|同居生活|عيش مشترك
age-gap|diferencia de edad|diferença de idade|différence d'âge|разница в возрасте|chênh lệch tuổi|niên hạ|年の差|나이차|فارق العمر|فرق السن
coming-of-age|coming-of-age story|growth|crecimiento|взросление|trưởng thành|성장물
fighting|fight|luta|lucha|combat|kavga|dövüş|sword fight|batalla|боевое|对战|戦闘|ต่อสู้|战斗|배틀|معارك|قتالي
action+fighting|アクション・バトル|バトル・アクション
organized-crime|crimen organizado|criminal organization|gizli organizasyon|organisation secrète|yeraltı|организованная преступность|crim organitzat|任侠|منظمات إجرامية
dark-fantasy|fantasía oscura|fantasia sombria|dark fantezi|karanlık fantazi|темне фентезі|тёмное фэнтези|ดาร์กแฟนตาซี|暗黑奇幻|فانتازيا سوداء|خيال مظلم
urban-fantasy|modern fantasy|fantasía urbana|городское фэнтези|都市异能|현대 판타지|خيال حضري
steampunk|стимпанк
cyberpunk|ciberpunk|киберпанк|サイバー
dystopian|dystopia|distopía|антиутопия|антиутопія|dystopie|عالم فاسد
space|espacial|espacio|espacio exterior|espaço|espace|uzay|uzay manga|космос|espai|vũ trụ|星际
western|oeste|occidental|vestern|вестерн|cowboys|cao bồi|ウエスタン|西部片|رعاة البقر
medieval|medievo|medieval area|orta çağ|средневековье|moyen âge|âu cổ|中世风|قرون وسطى
modern|moderno|moderne|modern hayat|contemporary|современность|hiện đại|hiện thực|현대물|حديث|عصري
war|guerra|guerre|savaş|война|війна|chiến tranh|perang|戦争もの|战争片|حروب
political|politics|política|politika|politique|политика|chính trị|борьба за власть|政治劇|权谋|سياسة
royalty|royal family|royal|nobleza|noblesse|realeza|kraliyet|аристократия|королевские дела|hoàng gia|cung đình|令嬢|貴族|宫廷|宫斗|왕족/귀족|귀족|ملكي|نبلاء|عائلة ملكية
showbiz|entertainment|farándula|giới giải trí|шоу-бизнес|eğlence|industria del entretenimiento|indústria de l'entreteniment|arts & entertainment|芸能|演艺圈|연예계물|ترفيه
workplace|work|work life|vida laboral|laboral|vie professionnelle|boulot|iş hayatı|empresa|职场剧|お仕事もの|仕事|職業もの|công sở|عمل|حياة العمل
college|university|universidad|universitario|campus|college life|üniversite|университет|університет|đại học|大学生|キャンパス|大学校园|حياة جامعية|kampus
academy|academia|akademi|académie|академия|магическая академия|học viện|マジックアカデミー|아카데미물
mythology|mitología|mitoloji|mythologie|myth|мифология|thần thoại|神话传说|ميثولوجيا
folklore|фольклор|folclore|falklor|民间故事|昔話|فلكلور|تراث شعبي
noir|нуар|film noir|فيلم نوار
spy|espionage|espion|espionnage|espionaje|espía|шпионаж|espionagem|gián điệp|スパイもの|谍战|첩보|تجسس|جاسوس
detective|dedektif|dedektiflik|detectivesc|детектив|trinh thám|สืบสวน|推理|侦探推理|探偵もの|추리|تحقيق|محقق|تحري
robots|robótica|робот|роботы|机械|ロボ|روبوت|آليات
dragon|dragones|dragão|dragões|ejderha|драконы|rồng|竜|드래곤|تنين
pirates|pirata|korsan|пираты|hải tặc|海賊もの|قرصان
suspense|suspenso|suspens|suspenseful|саспенс|hồi hộp|悬疑惊悚|긴장감|مشوق
suspense+horror|サスペンス・ホラー|ホラー・サスペンス
parody|parodia|parodie|parodi|пародия|пародія|nhại|戏仿|パロディもの|ساخر|سخرية
iyashikei|healing|reconfortante|heartwarming|relaxant|chill|іяшікей|chữa lành|癒し|ヒーリング|治愈系|치유|شفائي|مهدئ
wholesome|fluff|ngọt|sweet|sủng|tierno|милота|ほっこり|暖心|달달물|لطيف
gag-humor|gag|gag cartoons|comèdia de gags|gag comics|гэг-юмор|гэг|ギャグ・コメディ|コメディ・ギャグ|개그/코미디|جاج|نكات
dementia|demencia|madness|locura|безумие|điên loạn|insanity|精神错乱|خرف
avant-garde|vanguardia|avantguardisme|experimental|sperimentale|авангард|実験的|实验性|تجريبي
family|familia|famille|aile|family life|семья|gia đình|keluarga|ครอบครัว|家族もの|亲情|عائلي|أسرة
childcare|parentalité|parenthood|puericultura|crianza|baba & çocuk|baba-kız serisi|child raising|育児|子育てもの|萌娃|تربية الأطفال
pets|pet|mascotas|animais de estimação|animals de companyia|питомцы|宠物日常|حيوان أليف
idols|idols female|idols male|idols femenines|idols masculins|ídolo|айдол|айдолы|thần tượng|ไอดอล|アイドルもの|爱豆
performing-arts|arts escèniques|artes escénicas|artes cênicas|сценические искусства|舞台|مسرح
visual-arts|arts visuals|artes visuales|art|arte|sanat|drawing|рисование|искусство|artistes|芸術|アート|芸術・アート|رسم|فن
racing|race|carreras|corrida|yarış|гонки|đua xe|モータースポーツ|سباق
cars|car|autos|coches|carros|automóviles|araba|автомобили|машины|車|車・バイク|سيارة
team-sports|deportes de equipo|esportes de equipe|esports d'equip|командный спорт|球技|رياضة جماعية
combat-sports|esports de combat|deportes de combate|esportes de combate|боевые виды спорта|boxe & lutte|搏击|رياضة قتالية
esports|киберспорт|thể thao điện tử|电竞|이스포츠|الرياضات الإلكترونية
elf|elves|elfa|elfo|elfe|эльфы|эльф|tinh linh|เอลฟ์|エルフ耳|جان
beasts|bestias|bête|bestas|зверолюди|homme bête|野兽派|ケダモノ|수인|بهائم
maid|sirvienta|empregada|hizmetçi|горничная|hầu gái|メイドさん|خادمات
tsundere|цундэрэ|цундере|cin tsundere|تسوندري
yandere|яндере|яндэрэ|ياندري
tomboy|marimacho|пацанка|ボーイッシュ女子|مسترجلة
adult-cast|adult women|adult men|personajes adultos|personatges adults|personagens adultos|взрослые персонажи|社会人|شخصيات راشدة
cgdct|cute girls|moe|моэ|萌系|きらら系|美少女日常|فتيات لطيفات
omegaverse|omegavers|омегаверс|abo世界|alpha|オメガ|أوميجافيرس
guideverse|sentinel|гайдверс|ґідверс|дом/саб|センチネル
lgbtq|lgbt|lgbtqi|lgbtqia+|lgbtq+ themes|queer|лгбт|クィア|퀴어
biography|biographical|biografía|biografico|biographique|biyografi|биография|биографический|tiểu sử|実在|سيرة حياة
memoir|autobio|autobiographical|autobiográfico|memorias|memòries|мемуары|hồi ký|エッセイ|エッセイ・自伝|エッセイコミック|에세이|مذكرات
educational|educativo|educatiu|educação|éducatif|eğitim|образование|образовательная литература|informative|informativo|edukasi|giáo dục|教養|学习漫画|科普|학습|تثقيفي|تعليم
literature|literatura|littérature|edebiyat|литература|văn học|文芸|文学改编|fiction & literature|أدبي
bullying|bully|acoso|acoso escolar|harcèlement|zorbalar|zorbalık|травля|bắt nạt|perundungan|校园霸凌|학교폭력|تنمر مدرسي
anti-hero|antihéroe|anti-herói|антигерой|ダークヒーロー|بطل شرير
female-protagonist|protagonista femenina|protagonista feminina|главная героиня|heroine|女主人公もの|大女主|女主|능력녀|بطلة
male-protagonist|protagonista masculino|главный герой мужчина|男主|بطل ذكر
age-regression|rejuvenecimiento|若返りもの|عودة للطفولة
angels|ángeles|anjos|anges|melekler|ангелы|thiên thần|ملاك
anthropomorphism|anthropomorphic|antropomorfismo|antropomorfisme|антропоморфизм|animal characteristics|擬人|أنسنة
arranged-marriage|matrimonio concertado|casamento arranjado|görücü usulü|договорной брак|hôn nhân sắp đặt|契約結婚|계약결혼|زواج مرتب
artificial-intelligence|inteligencia artificial|yapay zeka|искусственный интеллект|人工智慧
bisexual|bisexualidad|бисексуальность|バイ|双性
cosplay|cosplaying|косплей|コスプレもの|تنكر
cyborg|cybernétique|cybernetics|киборг|机械改造
disability|discapacidad|deficiência|инвалидность|معاق
fairy|fairies|hada|fada|peri|феи|tiên nữ|جنية
femboy|trap|tomgirl|otokonoko|тома-гёрл|фембой|สาวดุ้น|男娘|오토코노코|فيمبوي
furry|furries|furro|фурри|kemono|獸人控|퍼리물|فوري
glasses|lentes|gafas|óculos|lunettes|gözlük|megane|очки|สาวแว่น|メガネ|眼鏡っ娘|نظارة
goblin|гоблины|โกบลิน|고블린물|عفريت صغير
gods|god|dios|dioses|deus|deuses|dieu|tanrı|боги|бог|thần|神様|إله
hikikomori|shut-in|neet|хикикомори|ニート|宅家
kemonomimi|animal ears|kemomimi|kemomi|orejas de animal|orelhas de animal|кемономими|สาวหูสัตว์|ケモミミ|獣耳女子
mermaid|sirena|sereia|sirène|русалка|tiên cá|マーメイド|حورية البحر
nekomimi|neko|cat ears|cat girl|chica gato|неко|猫娘|ネコミミ|فتاة قطة
non-human|nonhumanbeings|no humano|não humano|insan dışı|нелюди|人外もの|異類|مخلوقات غير بشرية
nudity|desnudos|nudez|nudité|çıplaklık|нагота|裸|تعري
nun|monja|freira|монахиня|sister nun|シスター|راهبات
nurse|enfermera|enfermeira|infirmière|hemşire|медсестра|y tá|พยาบาล|ナース|空姐护士|ممرض
office-lady|office ladies|สาวออฟฟิศ|女性会社員|موظفات
ojou-sama|rich girl|大小姐系|お嬢さま|فتاة ثرية
orphan|huérfano|órfão|yetim|сирота|孤儿院|أيتام
shrine-maiden|miko|มิโกะ|巫女さん|ميكو
succubus|súcubo|succube|суккуб|サキュバスもの|شيطانة
tanned-skin|dark skin|piel oscura|bronceada|pele escura|tan|tanlines|смуглая кожа|สาวผิวแทน|日焼け|黒ギャル|بشرة داكنة
teacher|profesor|profesora|profesores|professor|professora|professeur|öğretmen|учитель|giáo viên|อาจารย์|先生|女教師|老师|선생님|أستاذ|معلمة|معلم معلمة
teacher+romance|teacher student|sư đồ luyến
transgender|trans|transexual|transsexual|трансгендер|đổi giới|متحول جنسيًا
twins|gemelas|gemelos|gêmeos|jumeaux|ikizler|близнецы|song sinh|双子姉妹|توائم
vtuber|virtual youtuber|втубер|虚拟主播题材|バーチャルYouTuber|في تيوبر
werewolf|werewolves|hombre lobo|lobisomem|loup-garou|kurt adam|оборотень|người sói|人狼|ذئب بشري|оборотни
witch|witches|bruja|bruxa|sorcière|cadı|büyücü|ведьма|phù thủy|魔女もの|ساحرات
circus|circo|cirque|цирк
foreign|extranjero|estrangeiro|étranger|зарубежный|أجنبي
prison|prisión|prisão|cárcel|hapishane|тюрьма|nhà tù|حبس
rural|countryside|del campo|campo|деревня|köy|slow life|スローライフ|田园|种田|حياة ريفية
school-club|club|club activities|部活もの|ชมรม|نادي مدرسي
urban|urbano|urbana|city|ciudad|город|tổng tài|đô thị|都市もの|大都市|حضري|مدن
ancient-china|china antigua|древний китай|古代中国もの|中华风|中华古风
time-skip|salto temporal|salto no tempo|временной скачок
afterlife|vida después de la muerte|vida após a morte|загробная жизнь|死後|آخرة
alternate-universe|parallel world|universo alterno|universo alternativo|mundo paralelo|альтернативная вселенная|альтернативное настоящее|平行宇宙|パラレル|عالم مواز|عوالم متوازية
ahegao|ahegao face|ахегао
anal-sex|anal|focus anal|sexo anal|анал|アナル|肛門|شرجي
ashikoki|footjob|футджоб|足の恋
bondage|bdsm|sm|shibari|bondage bdsm|sm bdsm|бдсм|бондаж|domination|dominación|master servant|調教|SMプレイ|구속|تقييد وسيطرة
boobjob|paizuri|titfuck|tit job|пайзури|ปทุมถัน|جنس بالثدي
bukkake|букакке|buccake
cunnilingus|cunilingus|куннилингус|cunnilingus oral
defloration|desvirgamiento|desfloración|дефлорация|破处情节|處女喪失
dilf|daddy|ajusshi|ahjussi|старик
double-penetration|doble penetración|dupla penetração|двойное проникновение
exhibitionism|exhibicionismo|exibicionismo|exhibitionniste|voyeurism exhibitionism|эксгибиционизм|露出プレイ
feet|foot fetish|lamer pies|pies|ноги|足フェチもの
fellatio|blowjob|mamadas|boquete|oral|sexo oral|oral sex|минет|フェラ|口淫|구강성교|جنس فموي
femdom|female domination|dominant girl|фемдом|女王様|سيطرة أنثوية
filming|grabación|recording|camera|sex tape
fingering|dedilhada|fingerbang|фингеринг
futanari|chica con pene|futa|dickgirl|shemale|футанари|ฟุตะนาริ|扶他|فوتا
group-sex|group|orgy|orgia|gangbang|grupal|swinging|групповой секс|оргия|โดนรุม|多人|多人运动|輪姦|群p
handjob|дрочка|手淫
humiliation|humillación|humilhação|унижение|屈辱|إهانة
interracial|ir|межрасовый|黒人
lactation|lactancia|lactação|лактация|милк
large-breasts|big breasts|big boobs|huge breasts|gros seins|grandes pechos|tetonas|tetas grandes|pechos grandes|oppai|bakunyuu|busty|большая грудь|นมใหญ่|爆乳|ぼいん|대물|أثداء كبيرة
flat-chest|small breasts|small boobs|pechos pequeños|pettanko|маленькая грудь|นมเล็ก|ぺったんこ
lingerie|lencería|нижнее белье|内衣|ملابس داخلية نسائية
male-pregnancy|mpreg|мужская беременность|男性怀孕文|حمل ذكوري
masturbation|masturbación|masturbação|мастурбация|オナニー|手慰|عادة سرية
milf|maduras|cougar|милфы|милф|สาวใหญ่|人妻熟女|ميلف
mind-break|lavado mental erótico|เสพติด|快楽堕ち|悪堕ち|快乐堕落
nakadashi|creampie|cum inside|кримпай|内射|질싸
netorare|cuckold|cuckhold|нетораре|cắm sừng|ネトラレ|寝取られもの|绿帽|네토라레물|خيانة زوجية
netori|нетори|ネトリ
netorase|нетораcэ|ネトラセ
prostitution|prostitución|prostituição|проституция|援交|風俗|水商売|دعارة
public-sex|public|sexo en público|sexo público|exhibicionismo público|публичный секс|野外|مكان عام
sadism|sadismo|sadist|садизм
sex-toys|toys|juguetes sexuales|brinquedos sexuais|секс-игрушки|おもちゃ
stockings|medias|pantyhose|чулки|колготки|タイツ|黑丝|丝袜美腿
swapping|échangisme|partner swap|wife swap|свинг|夫婦交換
swimsuit|bikini|traje de baño|maiô|купальник|ビキニ|比基尼|مايوه
tentacles|tentáculos|тентакли|หนวด|触手もの|أذرع
threesome|trio|3 some|plan à 3|ménage à trois|тройничок|3p多人
uncensored|sin censura|sem censura|non-censuré|uncensore|decensored|descensurado|без цензуры|sansürsüz|không che|ไม่เซ็นเซอร์|无修|無碼|노모|غير خاضع للرقابة|بدون رقابة
virginity|virgin|virgen|vírgenes|virgem|девственность|девственница|処女|童貞|동정남
voyeur|voyeurism|voyeurismo|вуайеризм|盗撮|窥视
watersports|pissing|pee|golden shower|おしっこ
zoophilia|bestiality|zoofilia|bestialité|зоофилия|bestiality hentai
achromatic|black and white|blanco y negro|preto e branco|чёрно-белый|ภาพขาวดํา|モノクロ|黑白漫画
ai-generated|ai|ia|ai art|yapay zeka çeviri|ai çeviri|генерация ии|AIイラスト|AI作画|ai绘画|بالذكاء الاصطناعي
episodic|episódico|episodios autoconclusivos|1話完結|에피소드
non-fiction|no ficción|não-ficção|документальный|documentary|documentaire|ドキュメンタリー|実録|실화|وثائقي
short-form-chapter|short comics|ショート漫画|短话
battle-royale|battle royal|королевская битва|デスマッチ|باتل رويال
guns|gun|armas|armas de fuego|silah|огнестрельное оружие|ガンアクション|銃撃|枪战|سلاح
swordplay|swordsman|sword master|swords|espadas|esgrima con espada|фехтование|бои на мечах|kılıç|kiếm|剣|剣劇|剑客|سيوف|سياف
violence|violencia|violent|şiddet|насилие|жорстокість|жестокий мир|bạo lực|バイオレンス|暴力描写|عنيف
acting|actor|actores|actuación|актёрство|役者|俳優|演员|배우|ممثل
fashion|moda|мода|thời trang|おしゃれ|موضة
photography|fotografía|фотография|カメラ|تصوير فوتوغرافي
writing|writer|escritor|писатель|小説家|作家|مؤلف روايات
band|banda de música|группа|バンドもの|فرقة
dancing|dance|baile|danza|dança|dans|танцы|nhảy|舞踊|رقص شرقي
satire|sátira|сатира|社会風刺|هجاء
fake-relationship|fake dating|fake marriage|sahte evlilik|relación falsa|фиктивные отношения|偽装結婚|偽装|假结婚|زواج مزيف
friendship|amistad|amizade|amitié|arkadaşlık|дружба|tình bạn|persahabatan|友人|أصدقاء
kingdom-management|kingdom building|territory management|управление территорией|領地経営|种田经营|영지물|بناء مملكة
suicide|suicidio|самоубийство|自杀倾向
alchemy|alquimia|alchemist|алхимия|錬金術師|كيمياء قديمة
exorcism|exorcismo|exorcist|экзорцизм|エクソシスト|除灵|تعويذ
fairy-tale|cuento de hadas|conto de fadas|сказка|truyện cổ tích|メルヘン|حكايات خيالية
henshin|transformation|transformação|transformación|превращение|変身もの|تحول
shapeshifting|shapeshifter|cambiaformas|метаморф|متحولون
youkai|yokai|ёкай|妖怪もの|โยไค|يوكاي ياباني
baseball|béisbol|beisebol|бейсбол|bóng chày|قاعدة كرة
basketball|baloncesto|basquete|basket|баскетбол|bóng rổ|バスケ|سلة
boxing|boxeo|boxe|бокс|quyền anh|ملاكم
football|soccer|fútbol|futebol|футбол|bóng đá|サッカーもの
swimming|natación|natação|плавание|bơi lội|競泳
tennis|tenis|теннис|テニスもの
volleyball|voleibol|vôlei|волейбол|bóng chuyền|バレー|طائرة شاطئية
wrestling|lucha libre|luta livre|реслинг|プロレス|职业摔角
blackmail|chantaje|chantagem|chantage|шантаж|şantaj|tống tiền|恐喝|ابتزاز جنسي
brainwashing|hypnosis|hipnosis|hipnose|hypnose|hypno|mind control|control mental|controle da mente|гипноз|thôi miên|สะกดจิต|催眠|催眠術|최면|تنويم مغناطيسي|سيطرة على العقل
crossover|croosover|кроссовер|コラボ作品|تقاطع
drugs|drogas|drogue|наркотики|ma túy|クスリ|مخدر
economics|business|negocios|economía|ekonomi|экономика|kinh doanh|ビジネス|経済・ビジネス|ビジネス・経済|お金|商战|تجارة|أعمال
ero-guro|эрогуро|گورو
exiled|exile|exilio|изгнание|追放系|طرد
gambling|gamble|apuestas|apostas|азартные игры|cờ bạc|ギャンブルもの|赌博漫画|مقامرة
marriage|married|married life|matrimonio|casamento|mariage|evlilik|брак|hôn nhân|夫婦|新婚|婚后|결혼물|متزوجون
otaku-culture|otaku|cultura otaku|отаку|văn hoá otaku|オタク|宅系|أوتاكو
pregnancy|pregnant|embarazada|embarazo|gravidez|grossesse|impregnation|беременность|mang thai|妊婦|حامل
religion|religious|religião|inanç|религия|tôn giáo|宗教もの|ديني
slavery|slave|esclavo|escravidão|esclave|рабы|рабство|nô lệ|奴隷もの|عبيد
torture|tortura|пытки|tra tấn|拷問もの
travel|viaje|viagem|voyage|gezi|путешествие|du lịch|旅行・旅|رحلات
assassins|asesino|assassino|suikastçı|убийца|ассасин|sát thủ|アサシン|刺客|킬러|قاتل مأجور
cult|sect|secta|seita|секта|tà giáo|カルト宗教|طوائف
gangs|pandilla|gangues|çete|банда|băng đảng|抗争|عصابة
yakuza|якудза|極道|ヤクザもの|黑帮
aviation|pilot|piloto|авиация|パイロット|طيار
motorcycles|moto|мотоциклы|バイクもの|دراجة نارية
cheating|cheating infidelity|infidelity|infidelidad|infidelidade|adultery|adultère|traição|измена|ngoại tình|不倫|浮気もの|出轨偷情|불륜|خيانة عاطفية
heterosexual|hetero|straight|гетеро|ノンケ|طبيعي
inseki|step family|stepmother|madrastra|belle-mère|in-law|сводные|mẹ kế|義母|義妹|義姉|继母|زوجة أب
interspecies|межвидовые отношения|異種間|人外恋愛|حب بين الأنواع
polyamorous|polyamory|poliamor|полиамория|複数恋愛
romantic-subtext|subtexto romántico|rerefons romàntic|романтический подтекст|恋愛あり
teens-love|tl teens' love|тинслав|tl漫画|tlマンガ
unrequited-love|one-sided love|amor no correspondido|безответная любовь|yêu đơn phương|片想い|单相思|حب غير متبادل
time-loop|loop|bucle temporal|временная петля|vòng lặp thời gian|ループ|ループもの|루프물|تكرار الزمن
real-robot|リアルロボット系
agriculture|farming|farm|granja|фермерство|nông trại|農家|种田文|مزرعة
poverty|poor|pobreza|бедность|贫穷|فقير
type:manga|манга|манґа|มังงะ|มังงะญี่ปุ่น|japanese|漫画|マンガ|만화|مانغا|مانجا ياباني|jp
type:manhwa|manwha|manwha korean|korean|korea|манхва|маньхва|มังงะเกาหลี|มันฮวา|มังฮวา|韩国|マンファ|مانهوا كوري|مانهوا كورية|مانهوا كوريا|kr
type:manhua|chinese|маньхуа|มังงะจีน|มันฮัว|มังฮัว|국漫|中国|国产漫画|マンホア|مانها صيني|مانها صينية|cn|manfra chinese
type:comic|comix|oel|hq|hqs|çizgi roman|cartoon|western comics|graphic novel|novela gráfica|komik|комикс|комікс|欧美|欧美漫画|美漫|アメコミ|كوميك
type:european|bd|manfra
type:vietnamese|vncomic
type:rest|otro|outro|autre|diğer|другое|other asian|其它|غير ذلك
status:ongoing|publishing|releasing|en curso|em andamento|en cours|devam ediyor|выходит|продолжается|онгоинг|berjalan|đang tiến hành|กําลังอัปเดต|ยังไม่จบ|updating series|連載|连载|مستمرة
status:finished|completa|completas|completos|completed|complete|completo|completado|finalizado|terminé|terminado|tamamlandı|завершён|завершено|tamat|hoàn thành|full trọn bộ|จบแล้ว|การ์ตูนที่จบแล้ว|完結済み|완결만|مكتملة|منتهية|منتهي
status:hiatus|hiatus|paused|en pause|en pausa|em hiato|durduruldu|приостановлен|заморожен|tạm ngưng|พักชั่วคราว|休載|连载暂停|متوقف|متوقفة
status:cancelled|canceled|discontinued|dropped|cancelado|abandonné|iptal edildi|отменён|прекращён|đã hủy|ถูกยกเลิก|中断|ملغية
status:upcoming|not yet released|not yet published|coming soon|próximamente|em breve|à venir|çok yakında|анонс|sắp ra mắt|発売予定|未发布|قريبًا
rating:safe|all ages|sfw|seguro|sûr|general|безопасный|an toàn|ทั่วไป|一般向|非成人|آمنة
rating:suggestive|sugestivo|sugerente|suggestif|borderline h|непристойности|gợi cảm|微エロ|擦边
rating:erotica|fetish|fétichisme|erotic|erótico|érotique|erotik|softcore|エロチカ|إيروتيكا
rating:explicit|explicit|explícito|pornográfico|explicit sex|sexual content|contenido adulto|порнография|eksplisit|ポルノグラフィ|محتوى صريح
-|3d digital art|vietsub|no genre|节操|真人|泛爱|正能量|圆神领域|牛牛不哭|那年今天|spin off|自社作品|女性向けマンガ特集
loli|lolcon|лолкон
adventure|冒険活劇
gore|sangue
comedy|颜艺|笑える|кумедне
romance|恋|恋愛もの|ラブストーリー|кохання|перше кохання|первая любовь|first love|รักโรแมนติก|胸キュン|キュン|tình yêu|relationships|отношения|стосунки|爱
drama|虐心|泣ける|감동
historical|時代もの|історичний сеттинг|исторический сеттинг|middle ages
military|army|армія|солдаты
swordplay|sword fighting|бої на мечах|сражения на мечах|фехтування
guns|firearms|вогнепальна зброя|shooter|guns with girls|tiro
fighting|street fights|вуличні бої|бої|喧嘩|バトル漫画
non-human|гг не человек|гг не людина|non human mc
female-protagonist|гг жінка|гг женщина|female mc|female lead|strong female lead|女性视角
male-protagonist|гг чоловік|гг мужчина|male mc|male lead
overpowered|гг имба|гг імба|imba mc|op mc|asiri guclu|龙傲天|俺tueee|чит
genius|умный гг|гг розумний|smart gg|smart mc|斗智|battleofintellect|intelligent
regression|регресія|回归者|geçmişe dönme
returner|повернення героя
tower|підняття вежею|подъем по башне|tower climbing
dungeons|підземелля
cultivation|культивація
magic|магія|büyülü
mages|чарівники|волшебник|волшебники|wizard|sorcerer|маг|маги
magic+academy|magic academy|academia mágica|академия магии|академія магії|魔法学院
magical-creatures|волшебные существа|магические существа|міфічні істоти|чарівні істоти|criaturas mágicas|magical beasts
undead|нежить|нежить и зомби|нечисть
demon-lord|demon king|владыка демонов|владика демонів|rei demônio|rey demonio|iblis kral|ปีศาจราชา
heroes|hero|herói|герой|герої|anh hùng|kahraman|kahramanlar|ฮีโร่|勇者もの
knights|рыцарь|рыцари|лицар|лицарі|caballeros|cavaleiros|chevaliers|şövalye
guilds|гильдии|гильдия|гільдії|гільдія|gremio|guilda
empires|империи|империя|імперії|імперія|imperio
hunters|cazador|cazadores|caçador|caçadores|avcı|avci|chasseur|охотник|охотники|мисливці
mercenaries|mercenary|наёмник|наёмники|найманці|mercenario
artifacts|artefacts|артефакты|артефакти|artefactos|artefatos|легендарное оружие|legendary weapons
world-conquest|завоевание мира|завоювання світу|conquista do mundo|conquista del mundo
hidden-identity|identity hiding|secret identity|сокрытие личности|скрытие личности|приховування особистості|identidad oculta|identidade secreta|正体隠し
quests|квесты|квест|квести|misiones|missões
future|будущее|майбутнє|futuro|futur|futuristic|futurista|gelecek|近未来
rise-from-nothing|zero to hero|weak to strong|逆袭打脸|下剋上|成长型主角
tournament|torneo|torneio|tournoi|турнир|турнір|turnuva|tournament arc
friends-to-lovers|від друзів до коханців|from friends to lovers|de amigos a amantes
enemies-to-lovers|від ненависті до кохання|from enemies to lovers|enemy to lovers|de enemigos a amantes|odio amor|love hate|від ворогів до коханців
obsessive-love|obsession|obsesión|obsessão|одержимість|одержимость|навязчивая любовь|집착남|집착물|ヤンデレ男子|obsessive|possessive|독점욕
social-issues|社会|social|социальное|социальные проблемы|sosyal|ação social|社会问题|社会派ドラマ
inspirational|inspiring|motivational|励ましの物語|感動|uplifting
dark|暗黑|darkness|karanlık|karanlik|тьма|темне|ダークな世界
dark-romance|дарк романтика|тёмная романтика|romance oscuro|romance sombrio
doting-love|甜宠|宠文|宠爱|doting|溺愛系|溺愛もの|溺愛男子
ceo|总裁|霸总总裁|霸道总裁|jefe|patron|patrão|billionaire|ceo romance|社長もの|재벌
bishoujo|бисёдзё|бишоджо|милые красавицы|美人|正妹
bishounen|бисёнэн|бишонен|handsome man|美形|花美男
otome-game|juego otome|jogo otome|otome oyunu|отомэ|отоме игра|乙女|乙女ゲー
cats|cat|gato|chat|кошки|коты|коти|kedi|แมว|ねこ
muscles|musculos|musculosa|musculoso|muscle girl|sports body|筋肉女子|macho
nerd|geek|眼镜控
glasses|メガネ男子|眼镜娘
otaku-culture|宅男|культура отаку|サブカル
omegaverse|альфа альфа|альфа бета|альфа омега|бета альфа|омега бета|омега омега|バース系|バース系・特殊設定
guideverse|провідники|еспери|еспер|есперы
delinquents|不良漫画
villain|лиходії|恶役|враги|вороги
curses|прокляття
bodyswap|обмін тілами|обмен телами и душами|مبادلة الأجساد|مبارلة الأجساد|สลับร่าง ชาย หญิง
amnesia|втрата пам'яті|потеря памяти|pérdida de memoria|perda de memória
age-gap|різниця у віці|年の差カップル
love-triangle|любовний трикутник|любовный многоугольник|любовный треугольник и больше|любовний квадрат
childhood-friends|друзі дитинства|幼馴染もの|friends since childhood
time-travel|подорожі у часі|стрибок у часі|タイムリープもの
unrequited-love|нерозділене кохання
genderswap|гендерна інтрига|genderbend
crossdressing|伪娘哲学|кроссдрессинг
boys-love|耽美花园|붕탁|мужеложество|gays|gay|молодший актив|молодший пасив|старший актив|старший пасив|габаритний актив|габаритний пасив|старший уке|старший семе|молодший уке|молодший семе|uke|seme
girls-love|百合花园|lesbian|lesbianas|лесбиянки
harem|后宫闪光|male harem protagonist
virtual-reality|віртуальна реальність
slice-of-life|епізод життя|шматочок життя|побут|кусочек жизни|hayattan bir parça|yaşamdan alıntı|um recorte da vida|acontecimientos de la vida|สะท้อนชีวิต|暮らし|vida
modern|сучасність|сучасний сетинг
violence|насилля|жестокость|умеренная жестокость|aşırı şiddet|えぐい
bullying|знущання|虐待|いじめられっ子
aliens|прибульці|инопланетяне|пришельцы
ghosts|привиди|злой дух|злі духи|evil spirits|приведения
beasts|звірі|звірі та люди|beastmen|beastman
furry|фурі|福瑞
angels|янголи
goblin|гобліни
elf|ельфи|エルフもの|エルフ娘
monsters|чудовиська|スライム
monster-girls|монстродевушка|монстродевушки
vampires|吸血
crime|злочини|злочин|преступления|криминал преступники|криминал|криміна́л
police|поліція
mafia|мафія
ninja|нінджя|ніндзя
zombies|зомбі|ผี ซอมบี้
yakuza|якудзи
gyaru|ґяру
video-games|відео ігри|gaming elements|рольові ігри|rpg
office-workers+romance|オフィスラブ
office-workers|офісні працівники|employee
showbiz|шоубіз|шоу бізнес|明星|celebrities|celebrity
visual-arts|мистецтво|漫画家
cooking|куховарення|кулінарія|料理漫画|スイーツ
medical|лікарня|больница
pregnancy|вагітність|preñez|schwangerschaft
male-pregnancy|чоловіча вагітність
adaptation|адаптація|漫改
artbook|артбук
full-color|полноцветный|цветной|a todo color|colored|semi colored
cgi|3d|3д|3dcg|cg collection
doujinshi|печать|дöдзинси
self-published|авторська робота|авторский роман|авторський роман
reincarnation|реінкарнація|past life
dementia|божевілля|деменція|loucura
psychological|angst|ангст|angústia
cheating|зрада|inmoral|有夫之妇
suspense|惊险|stalker
fairy-tale|казка|сказки
religion|お寺|神社|церковь
military+historical|戦国|戰國|戦国時代
cute-boys-doing-cute-things|милые парни
cgdct|cgdct|милые девушки
marriage|свадьба|весілля|結婚もの|媳妇|wife
educational|雑学|ためになる
travel|путешествия
revenge|ざまぁ|ざまぁ展開
villainess|女恶役
exiled|追放もの|вигнання
slavery|раб|рабыни
tsundere|ツンデレ男子
transgender|трансгендери
lgbtq|лгбт на втором плане
kemonomimi|ушастые
traditional-games|традиционные игры|games tradicionais
death-game|игра с высокими ставками
detective|детективы|推理漫画
super-power|суперсили|異能力|парапсихологія|парапсихология|psychic powers|psychic|навыки способности|skills abilities
time-loop|петля времени
shoujo|少女向け|乙女向け
seinen|青年向け|メンズコミック|хлопцям
josei|レディコミ|レディースコミック|淑女漫画|大人女子
kids|兒童漫畫|少儿
tragedy|绝望|絶望|нещасливий фінал|плохой конец|bad ending|sad ending
wholesome|щасливий фінал|happy ending|хэппи энд
childcare|діти|bebek|bebes|baby|babies
gods|神魔|ギリシャ神話
animals|どうぶつ|犬猫|犬|dog|馬
pets|animal companions|животные компаньоны
cars|машини
martial-arts|kung fu|фінт|格闘技もの|فنون الدفاع عن النفس
post-apocalyptic|постапокаліптика|постапокалиптический
coming-of-age|развитие личности|character development
big-ass|big booty|culo grande|trasero grande|culonas|bunda grande|美臀|مؤخرة كبيرة|büyük popo
chubby|bbw|gordinho|gordinha|gordita|gordas|толстушки|plump|chubby girl
hairy|hairy female|hairy girl|peluda|волосатые женщины|hairy armpits|hairy pussy
spanking|nalgadas|порка
x-ray|рентген|x-rays
sole-female|solo girl|solo female|одна девушка
sole-male|solo male|solo hombres|одиночка мужчина
feminization|feminisation|феминизация|feminización
vanilla|vainilla|обычный секс|ванилла|vanilla sex
large-breasts|big tits|pechos enormes|peitos grandes|огромная грудь|童颜巨乳|big natural tits
facial|cumshots
strap-on|pegging|страпон
futanari|扶他乐园|solo futa|futanari x female|futanari x male
erotic-piercings|piercing|nipple piercing|пирсинг
cunnilingus|кунилингус|анилингус|beijo grego
sadism+masochism|садизм мазохізм|sadomasochism|sadomaso
nakadashi|кремпай|internal cumshot
deepthroat|garganta profunda|глубокий минет
swimsuit|бикини|biquíni|bañador|купальники
exhibitionism|в общественном месте|публично|public nudity
masturbation|дилдо|вибратор
tentacles|тентаклі
sweat|sweating
mind-break|corruption|corrupción|corrupção
demons|демони|iblisler
music|музика
magic|махо шьонен
primarily-teen-cast|高校生|teens|teen boys|teen girls
award-winning|award winner
furry|獣人|もふもふ
marriage|婚約破棄
virtual-reality|realité virtuel
swordplay|swormanship
drama|切ない|人情
inflation|body inflation|belly inflation|inflación|stomach bulge|tummy bulge|stomach deformation
big-penis|big cock|huge penis|big dick|huge cock|pau grande|verga grande|большой член|large penis
married-woman|housewife|housewives|married women|casada|замужняя|少妇
family|brother and sister|brother sister|брат сестра|брат і сестра|姉妹|兄弟|hermanos|irmãos|พี่สาว น้องสาว
big-ass|bigass
futanari|futanari x futanari
girls-love|yuri and lesbian
rise-from-nothing|de débil a fuerte
uncensored|ncensored
royalty|aristocracy|nobility
reincarnation|memories from another world
fantasy|西方魔幻
inflation|deformación de estomago
shoujo|shouji
bishoujo|bishoujo
bishounen|bishounen
action|filme de ação
`;
