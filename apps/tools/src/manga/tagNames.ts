// What each tag of tags.ts is called in the app's five languages: id | English | Arabic | Japanese | Korean | Chinese.
// No two tags share a name within one language, however it is typed (tests/mangatags.cjs). The kinds that are not tags —
// the types, the states of a series, the age ratings — stand at the end, so the finder and the typed field know their words.
export const TAG_NAMES = `
action|Action|أكشن|アクション|액션|动作
adventure|Adventure|مغامرة|アドベンチャー|모험|冒险
boys-love|Boys' Love|ياوي|ボーイズラブ|BL|耽美
comedy|Comedy|كوميديا|コメディ|코미디|喜剧
crime|Crime|جريمة|犯罪|범죄|犯罪
drama|Drama|دراما|ドラマ|드라마|剧情
fantasy|Fantasy|فانتازيا|ファンタジー|판타지|奇幻
girls-love|Girls' Love|يوري|百合|백합|百合
historical|Historical|تاريخي|歴史|역사|历史
horror|Horror|رعب|ホラー|호러|恐怖
isekai|Isekai|إيسيكاي|異世界|이세계|异世界
magical-girls|Magical Girls|فتيات ساحرات|魔法少女|마법소녀|魔法少女
mecha|Mecha|ميكا|メカ|메카|机甲
medical|Medical|طبي|医療|의료|医疗
mystery|Mystery|غموض|ミステリー|미스터리|悬疑
philosophical|Philosophical|فلسفي|哲学|철학|哲学
psychological|Psychological|نفسي|サイコ|심리|心理
romance|Romance|رومانسية|恋愛|로맨스|恋爱
sci-fi|Sci-Fi|خيال علمي|SF|SF|科幻
slice-of-life|Slice of Life|الحياة اليومية|日常|일상|日常
sports|Sports|رياضة|スポーツ|스포츠|运动
superhero|Superhero|أبطال خارقون|スーパーヒーロー|슈퍼히어로|超级英雄
thriller|Thriller|تشويق|スリラー|스릴러|惊悚
tragedy|Tragedy|مأساة|悲劇|비극|悲剧
wuxia|Wuxia|ووشيا|武侠|무협|武侠
ecchi|Ecchi|إيتشي|エッチ|엣치|卖肉
mature|Mature|للناضجين|大人向け|어른용|成熟向
smut|Smut|مشاهد جنسية|官能|고수위|香艳
adult|Adult|للبالغين|アダルト|성인|成人
hentai|Hentai|هنتاي|成人向け|헨타이|工口
aliens|Aliens|كائنات فضائية|宇宙人|외계인|外星人
animals|Animals|حيوانات|動物|동물|动物
cooking|Cooking|طبخ|料理|요리|美食
crossdressing|Crossdressing|تنكر بزي الجنس الآخر|異性装|이성 복장|异装
delinquents|Delinquents|مشاغبون|不良|불량배|不良少年
demons|Demons|شياطين|悪魔|악마|恶魔
genderswap|Genderswap|تبدل الجنس|性転換|성전환|性转换
ghosts|Ghosts|أشباح|幽霊|유령|幽灵
gyaru|Gyaru|غيارو|ギャル|갸루|辣妹
harem|Harem|حريم|ハーレム|하렘|后宫
incest|Incest|سفاح القربى|近親相姦|근친|近亲
loli|Loli|لولي|ロリ|로리|萝莉
mafia|Mafia|مافيا|マフィア|마피아|黑手党
magic|Magic|سحر|魔法|마법|魔法
mahjong|Mahjong|ماهجونغ|麻雀|마작|麻将
martial-arts|Martial Arts|فنون قتالية|武術|무술|武术
military|Military|عسكري|ミリタリー|밀리터리|军事
monster-girls|Monster Girls|فتيات وحوش|モンスター娘|몬스터 소녀|魔物娘
monsters|Monsters|وحوش|モンスター|몬스터|怪物
music|Music|موسيقى|音楽|음악|音乐
ninja|Ninja|نينجا|忍者|닌자|忍者
office-workers|Office Workers|موظفو مكاتب|会社員|직장인|上班族
police|Police|شرطة|警察|경찰|警察
post-apocalyptic|Post-Apocalyptic|ما بعد نهاية العالم|ポストアポカリプス|포스트 아포칼립스|末世
reincarnation|Reincarnation|تناسخ|転生|환생|转生
reverse-harem|Reverse Harem|حريم معكوس|逆ハーレム|역하렘|逆后宫
samurai|Samurai|ساموراي|侍|사무라이|武士
school-life|School Life|حياة مدرسية|学園|학원|校园
shota|Shota|شوتا|ショタ|쇼타|正太
supernatural|Supernatural|خوارق|超常|초자연|超自然
survival|Survival|صراع البقاء|サバイバル|서바이벌|生存
time-travel|Time Travel|سفر عبر الزمن|タイムトラベル|시간 여행|时间旅行
traditional-games|Traditional Games|ألعاب تقليدية|伝統的なゲーム|전통 놀이|传统游戏
vampires|Vampires|مصاصو دماء|吸血鬼|뱀파이어|吸血鬼
video-games|Video Games|ألعاب فيديو|ゲーム|게임|电子游戏
villainess|Villainess|شريرة|悪役令嬢|악역 영애|恶役千金
virtual-reality|Virtual Reality|واقع افتراضي|仮想現実|가상현실|虚拟现实
zombies|Zombies|زومبي|ゾンビ|좀비|僵尸
4-koma|4-Koma|أربعة إطارات|4コマ|4컷|四格
adaptation|Adaptation|مقتبس|コミカライズ|각색|改编
anthology|Anthology|مختارات|アンソロジー|앤솔러지|短篇集
award-winning|Award Winning|حائز على جوائز|受賞作|수상작|获奖作品
doujinshi|Doujinshi|دوجينشي|同人誌|동인지|同人志
fan-colored|Fan Colored|تلوين المعجبين|ファン彩色|팬 채색|粉丝上色
full-color|Full Color|ملون بالكامل|フルカラー|풀컬러|全彩
long-strip|Long Strip (Webtoon)|شريط طويل (ويبتون)|縦読み（ウェブトゥーン）|세로 스크롤 (웹툰)|长条（条漫）
official-colored|Official Colored|تلوين رسمي|公式彩色|공식 채색|官方上色
oneshot|Oneshot|فصل واحد|読み切り|단편|单篇
self-published|Self-Published|نشر ذاتي|個人出版|자비 출판|自主出版
web-comic|Web Comic|قصص ويب مصورة|ウェブコミック|웹코믹|网络漫画
novel|Novel|رواية|小説|소설|小说
artbook|Artbook|كتاب رسوم|画集|화집|画集
gore|Gore|مشاهد دموية|グロ|고어|血腥
sexual-violence|Sexual Violence|عنف جنسي|性暴力|성폭력|性暴力
shounen|Shounen|شونين|少年|소년|少年
shoujo|Shoujo|شوجو|少女|순정|少女
seinen|Seinen|سينين|青年|청년|青年
josei|Josei|جوسيه|女性|여성|女性
kids|Kids|للأطفال|子ども向け|어린이|儿童
murim|Murim|موريم|武林|무림|武林
cultivation|Cultivation|صقل الطاقة الروحية|修行|수련|修真
xianxia|Xianxia|شيانشيا|仙侠|선협|仙侠
xuanhuan|Xuanhuan|شوانهوان|玄幻|현환|玄幻
system|System|نظام مستويات|システム|시스템|系统
regression|Regression|عودة بالزمن|回帰|회귀|回归
returner|Returner|العائد|帰還者|귀환자|归来者
transmigration|Transmigration|انتقال الروح|憑依|빙의|穿越
revenge|Revenge|انتقام|復讐|복수|复仇
super-power|Super Power|قوى خارقة|超能力|초능력|超能力
overpowered|Overpowered|بطل لا يُقهر|最強|먼치킨|无敌
dungeons|Dungeons|زنزانات|ダンジョン|던전|地下城
tower|Tower|البرج|塔|탑|塔
necromancer|Necromancer|مستحضر الأرواح|ネクロマンサー|네크로맨서|死灵法师
genius|Genius|عبقري|天才|천재|天才
villain|Villain|شرير|悪役|악당|反派
death-game|Death Game|لعبة موت|デスゲーム|데스 게임|死亡游戏
strategy-game|Strategy Game|لعبة استراتيجية|ストラテジーゲーム|전략 게임|策略游戏
amnesia|Amnesia|فقدان الذاكرة|記憶喪失|기억상실|失忆
conspiracy|Conspiracy|مؤامرة|陰謀|음모|阴谋
curses|Curses|لعنات|呪い|저주|诅咒
bodyswap|Bodyswap|تبادل الأجساد|入れ替わり|몸 바뀜|互换身体
love-triangle|Love Triangle|مثلث حب|三角関係|삼각관계|三角恋
childhood-friends|Childhood Friends|أصدقاء الطفولة|幼なじみ|소꿉친구|青梅竹马
cohabitation|Cohabitation|سكن مشترك|同居|동거|同居
age-gap|Age Gap|فارق السن|歳の差|나이 차이|年龄差
coming-of-age|Coming of Age|النضوج|成長物語|성장|成长
fighting|Fighting|قتال|バトル|격투|格斗
organized-crime|Organized Crime|جريمة منظمة|犯罪組織|범죄 조직|犯罪组织
dark-fantasy|Dark Fantasy|فانتازيا مظلمة|ダークファンタジー|다크 판타지|黑暗奇幻
urban-fantasy|Urban Fantasy|فانتازيا حضرية|アーバンファンタジー|어반 판타지|都市奇幻
steampunk|Steampunk|ستيم بانك|スチームパンク|스팀펑크|蒸汽朋克
cyberpunk|Cyberpunk|سايبربانك|サイバーパンク|사이버펑크|赛博朋克
dystopian|Dystopian|ديستوبيا|ディストピア|디스토피아|反乌托邦
space|Space|فضاء|宇宙|우주|太空
western|Western|الغرب الأمريكي|西部劇|서부극|西部
medieval|Medieval|العصور الوسطى|中世|중세|中世纪
modern|Modern|معاصر|現代|현대|现代
war|War|حرب|戦争|전쟁|战争
political|Political|سياسي|政治|정치|政治
royalty|Royalty|بلاط ملكي|王族|왕족|王室
showbiz|Showbiz|عالم الفن|芸能界|연예계|娱乐圈
workplace|Workplace|بيئة العمل|お仕事|직장|职场
college|College|جامعة|大学|대학|大学
academy|Academy|أكاديمية|アカデミー|아카데미|学院
mythology|Mythology|أساطير|神話|신화|神话
folklore|Folklore|حكايات شعبية|民話|민담|民间传说
noir|Noir|نوار|ノワール|누아르|黑色风格
spy|Spy|جواسيس|スパイ|스파이|间谍
detective|Detective|محققون|探偵|탐정|侦探
robots|Robots|روبوتات|ロボット|로봇|机器人
dragon|Dragon|تنانين|ドラゴン|용|龙
pirates|Pirates|قراصنة|海賊|해적|海盗
suspense|Suspense|ترقب|サスペンス|서스펜스|悬念
parody|Parody|محاكاة ساخرة|パロディ|패러디|恶搞
iyashikei|Iyashikei|مريح للنفس|癒し系|힐링|治愈
wholesome|Wholesome|لطيف ودافئ|ほのぼの|훈훈함|温馨
gag-humor|Gag Humor|فكاهة|ギャグ|개그|爆笑
dementia|Dementia|جنون|狂気|광기|疯狂
avant-garde|Avant Garde|طليعي|アバンギャルド|아방가르드|先锋
family|Family|عائلة|家族|가족|家庭
childcare|Childcare|رعاية الأطفال|子育て|육아|育儿
pets|Pets|حيوانات أليفة|ペット|반려동물|宠物
idols|Idols|آيدول|アイドル|아이돌|偶像
performing-arts|Performing Arts|فنون الأداء|舞台芸術|공연 예술|表演艺术
visual-arts|Visual Arts|فنون بصرية|美術|시각 예술|视觉艺术
racing|Racing|سباقات|レース|레이싱|竞速
cars|Cars|سيارات|自動車|자동차|汽车
team-sports|Team Sports|رياضات جماعية|団体競技|단체 스포츠|团队运动
combat-sports|Combat Sports|رياضات قتالية|格闘技|격투기|格斗竞技
esports|Esports|رياضات إلكترونية|eスポーツ|e스포츠|电子竞技
elf|Elf|إلف|エルフ|엘프|精灵
beasts|Beasts|مخلوقات برية|獣|짐승|野兽
maid|Maid|خادمة|メイド|메이드|女仆
tsundere|Tsundere|تسونديري|ツンデレ|츤데레|傲娇
yandere|Yandere|يانديري|ヤンデレ|얀데레|病娇
tomboy|Tomboy|فتاة مسترجلة|ボーイッシュ|보이시|假小子
adult-cast|Adult Cast|معظم الشخصيات بالغون|大人が中心|성인 중심|成年人为主
cgdct|Cute Girls Doing Cute Things|يوميات فتيات لطيفات|かわいい女子の日常|귀여운 소녀들의 일상|可爱女孩日常
omegaverse|Omegaverse|أوميغافيرس|オメガバース|오메가버스|ABO
guideverse|Guideverse|غايدفيرس|センチネルバース|가이드버스|哨兵向导
lgbtq|LGBTQ+|LGBTQ+|LGBTQ+|LGBTQ+|LGBTQ+
biography|Biography|سيرة|伝記|전기|传记
memoir|Memoir|سيرة ذاتية|自伝|자서전|自传
educational|Educational|تعليمي|学習|교육|教育
literature|Literature|أدب|文学|문학|文学
bullying|Bullying|تنمر|いじめ|따돌림|霸凌
anti-hero|Anti-Hero|بطل مضاد|アンチヒーロー|안티히어로|反英雄
elderly-protagonist|Elderly Protagonist|بطل مسن|高齢の主人公|노년 주인공|老年主角
ensemble-cast|Ensemble Cast|بطولة جماعية|群像劇|군상극|群像剧
estranged-family|Estranged Family|عائلة متباعدة|疎遠な家族|소원한 가족|疏远的家人
female-protagonist|Female Protagonist|بطولة نسائية|女主人公|여주인공|女主角
male-protagonist|Male Protagonist|بطولة رجالية|男主人公|남주인공|男主角
primarily-animal-cast|Primarily Animal Cast|معظم الشخصيات حيوانات|動物が中心|동물 중심|动物为主
primarily-child-cast|Primarily Child Cast|معظم الشخصيات أطفال|子どもが中心|어린이 중심|儿童为主
primarily-female-cast|Primarily Female Cast|معظم الشخصيات نساء|女性が中心|여성 중심|女性为主
primarily-male-cast|Primarily Male Cast|معظم الشخصيات رجال|男性が中心|남성 중심|男性为主
primarily-teen-cast|Primarily Teen Cast|معظم الشخصيات مراهقون|10代が中心|십대 중심|青少年为主
age-regression|Age Regression|عودة إلى الصغر|若返り|회춘|返老还童
agender|Agender|لا جندري|アジェンダー|무성별|无性别
angels|Angels|ملائكة|天使|천사|天使
anthropomorphism|Anthropomorphism|تشخيص غير البشر|擬人化|의인화|拟人化
aromantic|Aromantic|لا رومانسي|アロマンティック|무로맨틱|无浪漫倾向
arranged-marriage|Arranged Marriage|زواج مدبر|政略結婚|정략결혼|包办婚姻
artificial-intelligence|Artificial Intelligence|ذكاء اصطناعي|人工知能|인공지능|人工智能
asexual|Asexual|لا جنسي|アセクシュアル|무성애|无性恋
bisexual|Bisexual|ازدواجية الميول|バイセクシュアル|양성애|双性恋
butler|Butler|كبير الخدم|執事|집사|管家
centaur|Centaur|قنطور|ケンタウロス|켄타우로스|半人马
chimera|Chimera|كيميرا|キメラ|키메라|奇美拉
chuunibyou|Chuunibyou|أوهام المراهقة|中二病|중2병|中二病
clone|Clone|استنساخ|クローン|복제인간|克隆人
cosplay|Cosplay|كوسبلاي|コスプレ|코스프레|角色扮演
cyborg|Cyborg|سايبورغ|サイボーグ|사이보그|改造人
dinosaurs|Dinosaurs|ديناصورات|恐竜|공룡|恐龙
disability|Disability|إعاقة|障害|장애|残障
dissociative-identities|Dissociative Identities|تعدد الشخصيات|多重人格|다중인격|多重人格
dullahan|Dullahan|دولاهان|デュラハン|듀라한|无头骑士
fairy|Fairy|جنيات|妖精|요정|妖精
femboy|Femboy|فتى أنثوي|男の娘|여장소년|伪娘
furry|Furry|حيوانات بهيئة بشر|ケモノ|퍼리|兽人
glasses|Glasses|نظارات|眼鏡|안경|眼镜
goblin|Goblin|غوبلن|ゴブリン|고블린|哥布林
gods|Gods|آلهة|神|신|神明
hikikomori|Hikikomori|منعزل في بيته|引きこもり|히키코모리|家里蹲
homeless|Homeless|بلا مأوى|ホームレス|노숙인|流浪者
kemonomimi|Kemonomimi|آذان الحيوانات|獣耳|동물 귀|兽耳
kuudere|Kuudere|كوديري|クーデレ|쿨데레|冷娇
mermaid|Mermaid|حوريات البحر|人魚|인어|人鱼
monster-boy|Monster Boy|فتى وحش|モンスター男子|몬스터 소년|魔物男子
nekomimi|Nekomimi|آذان القطط|猫耳|고양이 귀|猫耳
non-human|Non-Human|غير بشري|人外|인외|非人类
nudity|Nudity|عري|ヌード|노출|裸露
nun|Nun|راهبة|修道女|수녀|修女
nurse|Nurse|ممرضة|看護師|간호사|护士
office-lady|Office Lady|موظفة مكتب|OL|오피스 레이디|女白领
oiran|Oiran|أويران|花魁|오이란|花魁
ojou-sama|Ojou-sama|آنسة من عائلة ثرية|お嬢様|아가씨|大小姐
orphan|Orphan|يتيم|孤児|고아|孤儿
shrine-maiden|Shrine Maiden|كاهنة الضريح|巫女|무녀|巫女
skeleton|Skeleton|هيكل عظمي|骸骨|해골|骷髅
succubus|Succubus|سكوبوس|サキュバス|서큐버스|魅魔
tanned-skin|Tanned Skin|بشرة سمراء|褐色肌|갈색 피부|小麦色皮肤
teacher|Teacher|معلم|教師|교사|教师
transgender|Transgender|عابر جنسيًا|トランスジェンダー|트랜스젠더|跨性别
twins|Twins|توأم|双子|쌍둥이|双胞胎
veterinarian|Veterinarian|طبيب بيطري|獣医|수의사|兽医
vikings|Vikings|فايكنغ|ヴァイキング|바이킹|维京人
vtuber|VTuber|يوتيوبر افتراضي|VTuber|버튜버|虚拟主播
werewolf|Werewolf|مستذئب|狼男|늑대인간|狼人
witch|Witch|ساحرة|魔女|마녀|女巫
bar|Bar|حانة|バー|술집|酒吧
boarding-school|Boarding School|مدرسة داخلية|寄宿学校|기숙학교|寄宿学校
camping|Camping|تخييم|キャンプ|캠핑|露营
circus|Circus|سيرك|サーカス|서커스|马戏团
coastal|Coastal|ساحل البحر|海辺|바닷가|海边
desert|Desert|صحراء|砂漠|사막|沙漠
foreign|Foreign|بلد أجنبي|外国|외국|异国
inn|Inn|نزل|旅館|여관|旅馆
konbini|Konbini|متجر صغير|コンビニ|편의점|便利店
middle-east|Middle East|الشرق الأوسط|中東|중동|中东
natural-disaster|Natural Disaster|كوارث طبيعية|自然災害|자연재해|自然灾害
outdoor-activities|Outdoor Activities|أنشطة في الهواء الطلق|アウトドア|아웃도어|户外活动
prison|Prison|سجن|刑務所|감옥|监狱
restaurant|Restaurant|مطعم|レストラン|식당|餐厅
rural|Rural|ريف|田舎|시골|乡村
school-club|School Club|أنشطة النادي المدرسي|部活|동아리|社团
snowscape|Snowscape|مناظر ثلجية|雪景色|설경|雪景
urban|Urban|مدينة|都会|도시|都市
wilderness|Wilderness|برية|秘境|야생|荒野
achronological-order|Achronological Order|أحداث غير مرتبة زمنيًا|時系列シャッフル|뒤섞인 시간순|非线性叙事
anachronism|Anachronism|مفارقة زمنية|時代錯誤|시대착오|时代错置
ancient-china|Ancient China|الصين القديمة|古代中国|고대 중국|古代中国
time-skip|Time Skip|قفزة زمنية|時間の飛躍|시간 점프|时间跳跃
afterlife|Afterlife|ما بعد الموت|死後の世界|사후 세계|死后世界
alternate-universe|Alternate Universe|كون بديل|パラレルワールド|평행세계|平行世界
augmented-reality|Augmented Reality|واقع معزز|拡張現実|증강현실|增强现实
ahegao|Ahegao|أهيغاو|アヘ顔|아헤가오|阿黑颜
amputation|Amputation|بتر الأطراف|四肢切断|사지 절단|截肢
anal-sex|Anal Sex|جنس شرجي|アナルセックス|애널|肛交
armpits|Armpits|الإبط|腋|겨드랑이|腋下
ashikoki|Ashikoki|إثارة بالقدم|足コキ|풋잡|足交
asphyxiation|Asphyxiation|خنق|窒息|질식|窒息
bondage|Bondage|تقييد|緊縛|본디지|捆绑
boobjob|Boobjob|جنس بالثديين|パイズリ|파이즈리|乳交
bukkake|Bukkake|قذف جماعي|ぶっかけ|부카케|集体颜射
cervix-penetration|Cervix Penetration|اختراق عنق الرحم|子宮姦|자궁구 삽입|子宫口插入
cumflation|Cumflation|انتفاخ بالمني|腹ボコ|복부 팽창|灌精鼓腹
cunnilingus|Cunnilingus|جنس فموي للمرأة|クンニ|커닐링구스|舔阴
deepthroat|Deepthroat|إيلاج حلقي|ディープスロート|딥스로트|深喉
defloration|Defloration|فض البكارة|破瓜|처녀 상실|破处
dilf|DILF|رجال ناضجون|DILF|DILF|熟男
double-penetration|Double Penetration|إيلاج مزدوج|二穴同時|이중 삽입|双穴插入
erotic-piercings|Erotic Piercings|ثقوب مثيرة|エロピアス|에로틱 피어싱|情趣穿环
exhibitionism|Exhibitionism|استعراء|露出|노출증|露出癖
facial|Facial|قذف على الوجه|顔射|안면 사정|颜射
feet|Feet|أقدام|足フェチ|발 페티시|足控
fellatio|Fellatio|جنس فموي للرجل|フェラチオ|펠라치오|口交
femdom|Femdom|هيمنة أنثوية|女性優位|펨돔|女性支配
filming|Filming|تصوير الجنس|ハメ撮り|촬영|性爱拍摄
fingering|Fingering|إثارة بالأصابع|手マン|핑거링|指交
fisting|Fisting|إيلاج القبضة|フィスト|피스팅|拳交
flat-chest|Flat Chest|صدر مسطح|貧乳|빈유|贫乳
futanari|Futanari|فوتاناري|ふたなり|후타나리|扶她
group-sex|Group Sex|جنس جماعي|乱交|난교|群交
hair-pulling|Hair Pulling|شد الشعر|髪引っ張り|머리채 잡기|拉扯头发
handjob|Handjob|إثارة باليد|手コキ|핸드잡|手交
human-pet|Human Pet|إنسان أليف|人間ペット|인간 펫|人宠
humiliation|Humiliation|إذلال|辱め|능욕|羞辱
hypersexuality|Hypersexuality|فرط الرغبة|性依存|성욕 과잉|性瘾
interracial|Interracial|أعراق مختلفة|異人種間|인종 간|跨人种
irrumatio|Irrumatio|إيلاج فموي قسري|イラマチオ|이라마치오|强制口交
lactation|Lactation|إدرار الحليب|母乳|모유|母乳
large-breasts|Large Breasts|صدر كبير|巨乳|거유|巨乳
lingerie|Lingerie|ملابس داخلية|ランジェリー|란제리|情趣内衣
male-pregnancy|Male Pregnancy|حمل الرجال|男性妊娠|남성 임신|男性怀孕
masochism|Masochism|مازوخية|マゾ|마조히즘|受虐
masturbation|Masturbation|استمناء|自慰|자위|自慰
mating-press|Mating Press|وضعية الكبس|種付けプレス|교배 프레스|种付位
milf|MILF|نساء ناضجات|熟女|밀프|熟女
mind-break|Mind Break|تحطيم الإرادة|精神崩壊|정신 붕괴|精神崩坏
nakadashi|Nakadashi|قذف داخلي|中出し|질내 사정|中出
netorare|Netorare|نيتوراري|寝取られ|네토라레|NTR
netorase|Netorase|نيتوراسي|寝取らせ|네토라세|绿帽癖
netori|Netori|نيتوري|寝取り|네토리|横刀夺爱
oyakodon|Oyakodon|أم وابنتها|親子丼|모녀덮밥|母女丼
pet-play|Pet Play|لعب دور الحيوان|ペットプレイ|펫 플레이|宠物扮演
prostitution|Prostitution|بغاء|売春|매춘|卖淫
public-sex|Public Sex|جنس في مكان عام|野外プレイ|야외 플레이|公共场所性爱
rimjob|Rimjob|لعق الشرج|アナル舐め|애널 핥기|舔肛
sadism|Sadism|سادية|サド|사디즘|施虐
scat|Scat|غائط|スカトロ|스캇|排泄物
scissoring|Scissoring|احتكاك نسائي|貝合わせ|가위치기|磨镜
sex-toys|Sex Toys|ألعاب جنسية|大人のおもちゃ|성인용품|情趣玩具
shimaidon|Shimaidon|شقيقتان معًا|姉妹丼|자매덮밥|姐妹丼
sixty-nine|Sixty-nine|الوضعية 69|シックスナイン|69 체위|69式
squirting|Squirting|قذف أنثوي|潮吹き|시오후키|潮吹
stockings|Stockings|جوارب طويلة|ストッキング|스타킹|丝袜
strap-on|Strap-on|قضيب صناعي|ペニバン|페니반|穿戴式阳具
sumata|Sumata|سوماتا|素股|스마타|素股
swapping|Swapping|تبادل الشركاء|スワッピング|스와핑|交换伴侣
sweat|Sweat|تعرق|汗|땀|汗水
swimsuit|Swimsuit|ملابس سباحة|水着|수영복|泳装
tentacles|Tentacles|مجسات|触手|촉수|触手
threesome|Threesome|جنس ثلاثي|3P|쓰리섬|三人行
uncensored|Uncensored|بلا رقابة|無修正|무수정|无码
virginity|Virginity|عذرية|処女・童貞|동정|处子
vore|Vore|ابتلاع|丸呑み|보어|吞食
voyeur|Voyeur|تلصص|覗き|관음|偷窥
watersports|Watersports|تبول|放尿|방뇨|放尿
zoophilia|Zoophilia|جنس مع الحيوانات|獣姦|수간|兽交
achromatic|Achromatic|أبيض وأسود|白黒|흑백|黑白
advertisement|Advertisement|إعلان|広告|광고|广告
ai-generated|AI-Generated|مصنوع بالذكاء الاصطناعي|AI生成|AI 생성|AI生成
cgi|CGI|رسوم حاسوبية|CG|CG|CG
episodic|Episodic|قصص منفصلة|一話完結|옴니버스|单元剧
flash|Flash|فلاش|Flash|플래시|Flash
full-cgi|Full CGI|رسوم حاسوبية بالكامل|フルCG|풀 CG|全CG
gekiga|Gekiga|غيكيغا|劇画|극화|剧画
graduation-project|Graduation Project|مشروع تخرج|卒業制作|졸업 작품|毕业作品
mixed-media|Mixed Media|وسائط مختلطة|ミクストメディア|혼합 매체|混合媒介
no-dialogue|No Dialogue|بلا حوار|セリフなし|무대사|无对白
non-fiction|Non-fiction|قصص حقيقية|ノンフィクション|논픽션|纪实
pov|POV|منظور الشخص الأول|一人称視点|1인칭 시점|第一人称视角
puppetry|Puppetry|دمى متحركة|人形劇|인형극|木偶剧
rotoscoping|Rotoscoping|روتوسكوب|ロトスコープ|로토스코핑|转描
short-form-chapter|Short-Form Chapter|فصول قصيرة|ショート|짧은 화|超短话
stop-motion|Stop Motion|إيقاف الحركة|コマ撮り|스톱모션|定格动画
vertical-video|Vertical Video|فيديو عمودي|縦型動画|세로 영상|竖屏视频
archery|Archery|رماية|弓道|활쏘기|射箭
battle-royale|Battle Royale|معركة البقاء الأخير|バトルロイヤル|배틀로얄|大逃杀
fugitive|Fugitive|هارب|逃亡者|도망자|逃亡者
guns|Guns|أسلحة نارية|銃|총|枪械
spearplay|Spearplay|قتال بالرماح|槍術|창술|枪术
swordplay|Swordplay|قتال بالسيوف|剣術|검술|剑术
violence|Violence|عنف|暴力|폭력|暴力
acting|Acting|تمثيل|演劇|연기|演戏
ballet|Ballet|باليه|バレエ|발레|芭蕾
calligraphy|Calligraphy|فن الخط|書道|서예|书法
crafts|Crafts|حرف يدوية|手芸|공예|手工艺
fashion|Fashion|أزياء|ファッション|패션|时尚
kabuki|Kabuki|كابوكي|歌舞伎|가부키|歌舞伎
makeup|Makeup|مكياج|メイク|화장|化妆
manzai|Manzai|مانزاي|漫才|만자이|漫才
modeling|Modeling|عرض أزياء|モデル|모델|模特
photography|Photography|تصوير|写真|사진|摄影
rakugo|Rakugo|راكوغو|落語|라쿠고|落语
writing|Writing|كتابة|執筆|글쓰기|写作
band|Band|فرقة موسيقية|バンド|밴드|乐队
classical-music|Classical Music|موسيقى كلاسيكية|クラシック音楽|클래식|古典音乐
dancing|Dancing|رقص|ダンス|춤|舞蹈
hip-hop-music|Hip-hop Music|هيب هوب|ヒップホップ|힙합|嘻哈
jazz-music|Jazz Music|جاز|ジャズ|재즈|爵士乐
metal-music|Metal Music|موسيقى الميتال|メタル|메탈|金属乐
musical-theater|Musical Theater|مسرح غنائي|ミュージカル|뮤지컬|音乐剧
rock-music|Rock Music|روك|ロック|록|摇滚
satire|Satire|هجاء ساخر|風刺|풍자|讽刺
slapstick|Slapstick|تهريج|ドタバタ|슬랩스틱|闹剧
surreal-comedy|Surreal Comedy|كوميديا عبثية|シュール|초현실 코미디|无厘头
class-struggle|Class Struggle|صراع طبقي|階級闘争|계급 투쟁|阶级斗争
eco-horror|Eco-Horror|رعب بيئي|エコホラー|에코 호러|生态恐怖
fake-relationship|Fake Relationship|علاقة مزيفة|偽装恋愛|가짜 연애|假扮情侣
friendship|Friendship|صداقة|友情|우정|友情
kingdom-management|Kingdom Management|إدارة مملكة|内政|영지 경영|领地经营
rehabilitation|Rehabilitation|إعادة تأهيل|リハビリ|재활|康复
suicide|Suicide|انتحار|自殺|자살|自杀
alchemy|Alchemy|خيمياء|錬金術|연금술|炼金术
exorcism|Exorcism|طرد الأرواح|悪魔祓い|퇴마|驱魔
fairy-tale|Fairy Tale|حكاية خرافية|おとぎ話|동화|童话
henshin|Henshin|تحول البطل|変身|변신|变身
kaiju|Kaiju|وحوش عملاقة|怪獣|괴수|怪兽
reverse-isekai|Reverse Isekai|إيسيكاي معكوس|逆異世界|역이세계|逆异世界
shapeshifting|Shapeshifting|تغيير الهيئة|変身能力|변신 능력|变形
youkai|Youkai|يوكاي|妖怪|요괴|妖怪
board-game|Board Game|ألعاب لوحية|ボードゲーム|보드게임|桌游
card-battle|Card Battle|نزال بالبطاقات|カードバトル|카드 배틀|卡牌对战
go|Go|غو|囲碁|바둑|围棋
karuta|Karuta|كاروتا|かるた|카루타|歌牌
poker|Poker|بوكر|ポーカー|포커|扑克
shogi|Shogi|شوغي|将棋|쇼기|将棋
acrobatics|Acrobatics|ألعاب بهلوانية|アクロバット|곡예|杂技
airsoft|Airsoft|إيرسوفت|サバゲー|에어소프트|气软枪
american-football|American Football|كرة القدم الأمريكية|アメフト|미식축구|美式橄榄球
athletics|Athletics|ألعاب القوى|陸上競技|육상|田径
badminton|Badminton|ريشة طائرة|バドミントン|배드민턴|羽毛球
baseball|Baseball|بيسبول|野球|야구|棒球
basketball|Basketball|كرة السلة|バスケットボール|농구|篮球
bowling|Bowling|بولينغ|ボウリング|볼링|保龄球
boxing|Boxing|ملاكمة|ボクシング|권투|拳击
cheerleading|Cheerleading|تشجيع|チアリーディング|치어리딩|啦啦队
cycling|Cycling|ركوب الدراجات|自転車|자전거|自行车
fencing|Fencing|مبارزة|フェンシング|펜싱|击剑
fishing|Fishing|صيد السمك|釣り|낚시|钓鱼
fitness|Fitness|لياقة بدنية|フィットネス|피트니스|健身
football|Football|كرة القدم|サッカー|축구|足球
golf|Golf|غولف|ゴルフ|골프|高尔夫
handball|Handball|كرة اليد|ハンドボール|핸드볼|手球
ice-sports|Ice Sports|رياضات الجليد|氷上競技|빙상 스포츠|冰上运动
judo|Judo|جودو|柔道|유도|柔道
lacrosse|Lacrosse|لاكروس|ラクロス|라크로스|长曲棍球
parkour|Parkour|باركور|パルクール|파쿠르|跑酷
rugby|Rugby|رغبي|ラグビー|럭비|橄榄球
scuba-diving|Scuba Diving|غوص|スキューバダイビング|스쿠버 다이빙|潜水
skateboarding|Skateboarding|تزلج على اللوح|スケートボード|스케이트보드|滑板
sumo|Sumo|سومو|相撲|스모|相扑
surfing|Surfing|ركوب الأمواج|サーフィン|서핑|冲浪
swimming|Swimming|سباحة|水泳|수영|游泳
table-tennis|Table Tennis|تنس الطاولة|卓球|탁구|乒乓球
tennis|Tennis|تنس|テニス|테니스|网球
volleyball|Volleyball|كرة الطائرة|バレーボール|배구|排球
wrestling|Wrestling|مصارعة|レスリング|레슬링|摔跤
adoption|Adoption|التبني|養子|입양|收养
astronomy|Astronomy|علم الفلك|天文|천문|天文
blackmail|Blackmail|ابتزاز|脅迫|협박|勒索
body-horror|Body Horror|رعب جسدي|ボディホラー|보디 호러|肉体恐怖
body-image|Body Image|صورة الجسد|体型の悩み|외모 고민|身材焦虑
brainwashing|Brainwashing|غسيل دماغ|洗脳|세뇌|洗脑
cannibalism|Cannibalism|أكل لحوم البشر|カニバリズム|식인|食人
chibi|Chibi|تشيبي|ちびキャラ|치비|Q版
cosmic-horror|Cosmic Horror|رعب كوني|コズミックホラー|코즈믹 호러|宇宙恐怖
creature-taming|Creature Taming|ترويض المخلوقات|テイム|테이밍|驯兽
crossover|Crossover|لقاء عوالم|クロスオーバー|크로스오버|跨界联动
denpa|Denpa|دينبا|電波系|전파계|电波系
drugs|Drugs|مخدرات|薬物|마약|毒品
economics|Economics|اقتصاد|経済|경제|经济
environmental|Environmental|بيئي|環境問題|환경|环保
ero-guro|Ero Guro|إيرو غورو|エログロ|에로구로|猎奇
exiled|Exiled|منفي|追放|추방|流放
filmmaking|Filmmaking|صناعة الأفلام|映画制作|영화 제작|电影制作
found-family|Found Family|عائلة بالاختيار|疑似家族|유사 가족|非血缘家人
gambling|Gambling|قمار|ギャンブル|도박|赌博
human-experimentation|Human Experimentation|تجارب على البشر|人体実験|인체 실험|人体实验
indigenous-cultures|Indigenous Cultures|ثقافات الشعوب الأصلية|先住民文化|원주민 문화|原住民文化
language-barrier|Language Barrier|حاجز اللغة|言葉の壁|언어 장벽|语言障碍
lost-civilization|Lost Civilization|حضارة مفقودة|失われた文明|잃어버린 문명|失落文明
marriage|Marriage|زواج|結婚|결혼|结婚
matriarchy|Matriarchy|مجتمع أمومي|女性社会|모계 사회|母系社会
memory-manipulation|Memory Manipulation|تلاعب بالذاكرة|記憶操作|기억 조작|操纵记忆
meta|Meta|كسر الجدار الرابع|メタ|메타|元叙事
mountaineering|Mountaineering|تسلق الجبال|登山|등산|登山
otaku-culture|Otaku Culture|ثقافة الأوتاكو|オタク文化|오타쿠 문화|宅文化
pandemic|Pandemic|جائحة|パンデミック|팬데믹|疫情
pregnancy|Pregnancy|حمل|妊娠|임신|怀孕
prophecy|Prophecy|نبوءة|予言|예언|预言
proxy-battle|Proxy Battle|قتال بالوكالة|代理戦闘|대리전|代理战斗
psychosexual|Psychosexual|نفسي جنسي|性心理|성심리|性心理
religion|Religion|دين|宗教|종교|宗教
rescue|Rescue|إنقاذ|救助|구조|救援
slavery|Slavery|عبودية|奴隷|노예|奴隶
software-development|Software Development|تطوير البرمجيات|プログラミング|소프트웨어 개발|软件开发
terrorism|Terrorism|إرهاب|テロ|테러|恐怖主义
torture|Torture|تعذيب|拷問|고문|拷问
travel|Travel|سفر|旅|여행|旅行
vocal-synth|Vocal Synth|غناء اصطناعي|音声合成|보컬 신스|歌声合成
assassins|Assassins|قتلة مأجورون|殺し屋|암살자|杀手
cult|Cult|طائفة|カルト|사이비 종교|邪教
firefighters|Firefighters|رجال إطفاء|消防士|소방관|消防员
gangs|Gangs|عصابات|ギャング|갱단|帮派
triads|Triads|عصابات الثالوث الصينية|三合会|삼합회|三合会
yakuza|Yakuza|ياكوزا|ヤクザ|야쿠자|日本黑道
aviation|Aviation|طيران|航空|항공|航空
mopeds|Mopeds|دراجات صغيرة|原付|스쿠터|轻便摩托
motorcycles|Motorcycles|دراجات نارية|バイク|오토바이|摩托车
ships|Ships|سفن|船|배|船舶
tanks|Tanks|دبابات|戦車|전차|坦克
trains|Trains|قطارات|鉄道|기차|火车
cheating|Cheating|خيانة|浮気|바람|出轨
heterosexual|Heterosexual|حب بين رجل وامرأة|異性愛|이성애|异性恋
inseki|Inseki|أقارب بلا رابط دم|義理の関係|의붓 관계|无血缘亲属
interspecies|Interspecies|حب بين الأجناس|異種族|이종족|跨种族
matchmaking|Matchmaking|توفيق بين الأزواج|縁結び|중매|相亲
mixed-gender-harem|Mixed Gender Harem|حريم مختلط|男女混合ハーレム|혼성 하렘|混合后宫
polyamorous|Polyamorous|تعدد العشاق|ポリアモリー|폴리아모리|多角恋
romantic-subtext|Romantic Subtext|لمسات رومانسية|恋愛要素|로맨스 요소|恋爱要素
teens-love|Teens' Love|رومانسية جريئة للنساء|ティーンズラブ|TL|TL
unrequited-love|Unrequited Love|حب من طرف واحد|片思い|짝사랑|单恋
space-opera|Space Opera|أوبرا الفضاء|スペースオペラ|스페이스 오페라|太空歌剧
time-loop|Time Loop|حلقة زمنية|タイムループ|타임루프|时间循环
tokusatsu|Tokusatsu|توكوساتسو|特撮|특촬|特摄
real-robot|Real Robot|روبوتات واقعية|リアルロボット|리얼 로봇|写实机器人
super-robot|Super Robot|روبوتات خارقة|スーパーロボット|슈퍼 로봇|超级机器人
agriculture|Agriculture|زراعة|農業|농업|农业
cute-boys-doing-cute-things|Cute Boys Doing Cute Things|يوميات فتيان لطفاء|かわいい男子の日常|귀여운 소년들의 일상|可爱男孩日常
horticulture|Horticulture|بستنة|園芸|원예|园艺
poverty|Poverty|فقر|貧困|빈곤|贫困
hidden-identity|Hidden Identity|هوية خفية|正体を隠す|정체 숨기기|隐藏身份
rise-from-nothing|Rise from Nothing|صعود من القاع|成り上がり|밑바닥에서 정상으로|逆袭
world-conquest|World Conquest|غزو العالم|世界征服|세계 정복|征服世界
quests|Quests|مهام|クエスト|퀘스트|任务
tournament|Tournament|بطولة|トーナメント|토너먼트|比武大会
friends-to-lovers|Friends to Lovers|من الصداقة إلى الحب|友達から恋人へ|친구에서 연인으로|友情变爱情
enemies-to-lovers|Enemies to Lovers|من العداوة إلى الحب|敵から恋人へ|혐관 로맨스|欢喜冤家
obsessive-love|Obsessive Love|حب مهووس|執着愛|집착|偏执爱
social-issues|Social Issues|قضايا اجتماعية|社会派|사회 문제|社会题材
demon-lord|Demon Lord|ملك الشياطين|魔王|마왕|魔王
heroes|Heroes|أبطال|勇者|용사|勇者
knights|Knights|فرسان|騎士|기사|骑士
guilds|Guilds|نقابات|ギルド|길드|公会
empires|Empires|إمبراطوريات|帝国|제국|帝国
hunters|Hunters|صيادون|ハンター|헌터|猎人
mercenaries|Mercenaries|مرتزقة|傭兵|용병|佣兵
mages|Mages|سحرة|魔法使い|마법사|魔法师
undead|Undead|اللاموتى|アンデッド|언데드|亡灵
magical-creatures|Magical Creatures|مخلوقات سحرية|幻獣|환수|神奇生物
artifacts|Artifacts|قطع أثرية سحرية|アーティファクト|아티팩트|神器
future|Future|المستقبل|未来|미래|未来
inspirational|Inspirational|ملهم|前向きになれる|희망적인|励志
dark|Dark|قاتم|ダーク|다크|黑暗
dark-romance|Dark Romance|رومانسية مظلمة|ダークロマンス|다크 로맨스|暗黑爱情
doting-love|Doting Love|حب ودلال|溺愛|총애|宠溺
ceo|CEO|رئيس شركة|社長|사장님|霸总
bishoujo|Beautiful Girls|فتيات جميلات|美少女|미소녀|美少女
bishounen|Handsome Boys|فتيان وسيمون|イケメン|미남|美男
otome-game|Otome Game|ألعاب أوتومي|乙女ゲーム|오토메 게임|乙女游戏
cats|Cats|قطط|猫|고양이|猫
muscles|Muscles|عضلات|筋肉|근육|肌肉
big-ass|Big Butt|أرداف كبيرة|巨尻|큰 엉덩이|巨臀
chubby|Chubby|ممتلئات|ぽっちゃり|통통|丰满
hairy|Hairy|شعر الجسم|体毛|체모|体毛
spanking|Spanking|صفع الأرداف|スパンキング|스팽킹|打屁股
x-ray|X-Ray View|منظر شفاف|断面図|투시|透视图
sole-female|Sole Female|أنثى واحدة|女性一人|여성 한 명|单女主
sole-male|Sole Male|ذكر واحد|男性一人|남성 한 명|单男主
feminization|Feminization|تأنيث|女性化|여성화|女性化
inflation|Inflation|انتفاخ الجسم|膨腹|팽창|膨胀
breast-expansion|Breast Expansion|تضخم الصدر|乳房肥大化|가슴 확대|乳房膨胀
big-penis|Big Penis|قضيب كبير|巨根|거근|大屌
married-woman|Married Woman|امرأة متزوجة|人妻|유부녀|人妻
vanilla|Vanilla|علاقة رقيقة|いちゃラブ|순애물|甜蜜性爱
nerd|Nerd|مهووس بالدراسة|ガリ勉|너드|书呆子
type:manga|Manga|مانجا|日本漫画|일본 만화|日漫
type:manhwa|Manhwa|مانهوا|韓国漫画|한국 만화|韩漫
type:manhua|Manhua|مانها|中国漫画|중국 만화|国漫
type:comic|Comic|كوميكس|英語コミック|영어권 만화|英语漫画
type:european|European|أوروبية|ヨーロッパ漫画|유럽 만화|欧洲漫画
type:latin|Latin American|أمريكية لاتينية|中南米漫画|중남미 만화|拉美漫画
type:indonesian|Indonesian|إندونيسية|インドネシア漫画|인도네시아 만화|印尼漫画
type:thai|Thai|تايلندية|タイ漫画|태국 만화|泰国漫画
type:vietnamese|Vietnamese|فيتنامية|ベトナム漫画|베트남 만화|越南漫画
type:arabic|Arabic|عربية|アラブ漫画|아랍 만화|阿拉伯漫画
type:rest|Other|أخرى|その他|기타|其他
audience:none|No audience given|بلا فئة محددة|指定なし|독자층 미지정|未注明读者群
status:ongoing|Ongoing|مستمر|連載中|연재중|连载中
status:finished|Finished|مكتمل|完結|완결|已完结
status:hiatus|On hiatus|متوقف مؤقتًا|休載中|휴재|休刊
status:cancelled|Cancelled|ملغى|打ち切り|연재 중단|停刊
status:upcoming|Not out yet|لم يصدر بعد|近日公開|공개 예정|即将推出
rating:safe|Safe|آمن|全年齢|전체 이용가|全年龄
rating:suggestive|Suggestive|موحٍ|きわどい|선정적|性感
rating:erotica|Erotica|إثارة جنسية|エロティカ|에로티카|情色
rating:explicit|Pornographic|إباحي|ポルノ|포르노|色情
`;
