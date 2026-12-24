// The magazines manga run in and the houses that publish them, by the names readers know them by: no catalogue lets one
// search for these, so the book of names has them from the start (and a field takes any other name as it is typed). name|other spellings.
const LIST = `
Weekly Shounen Jump|週刊少年ジャンプ|Shonen Jump|WSJ|소년 점프|周刊少年JUMP|شونن جامب
Shounen Jump+|少年ジャンプ+|Shonen Jump Plus|소년 점프 플러스|少年JUMP+|شونن جامب بلس
Jump SQ.|ジャンプSQ.|Jump Square|점프 스퀘어
Weekly Young Jump|週刊ヤングジャンプ|영 점프|周刊YOUNG JUMP|يونغ جامب
Tonari no Young Jump|となりのヤングジャンプ
Ultra Jump|ウルトラジャンプ|울트라 점프
V Jump|Vジャンプ
Saikyou Jump|最強ジャンプ
Grand Jump|グランドジャンプ
Jump GIGA|ジャンプGIGA
Weekly Shounen Magazine|週刊少年マガジン|Shonen Magazine|소년 매거진|周刊少年Magazine|شونن ماغازين
Bessatsu Shounen Magazine|別冊少年マガジン|별책 소년 매거진|别册少年Magazine
Monthly Shounen Magazine|月刊少年マガジン|월간 소년 매거진
Magazine Pocket|マガジンポケット|MagaPoke|マガポケ
Weekly Young Magazine|週刊ヤングマガジン|YanMaga|ヤンマガ|영 매거진
Young Magazine the 3rd|ヤングマガジン サード
Monthly Shounen Sirius|月刊少年シリウス|소년 시리우스
Good! Afternoon|good!アフタヌーン
Afternoon|アフタヌーン|애프터눈|月刊Afternoon
Morning|モーニング|모닝
Morning Two|モーニング・ツー
Evening|イブニング|이브닝
Magazine Special|マガジンSPECIAL
Weekly Shounen Sunday|週刊少年サンデー|Shonen Sunday|소년 선데이|周刊少年Sunday|شونن صنداي
Shounen Sunday Super|少年サンデーS
Sunday Webry|サンデーうぇぶり
Ura Sunday|裏サンデー|우라 선데이
MangaONE|マンガワン
Monthly Sunday Gene-X|月刊サンデーGX|Sunday GX
Big Comic|ビッグコミック|빅 코믹
Big Comic Original|ビッグコミックオリジナル
Big Comic Spirits|ビッグコミックスピリッツ|빅 코믹 스피리츠
Big Comic Superior|ビッグコミックスペリオール
CoroCoro Comic|コロコロコミック|월간 코로코로 코믹
Weekly Shounen Champion|週刊少年チャンピオン|Shonen Champion|소년 챔피언
Bessatsu Shounen Champion|別冊少年チャンピオン
Young Champion|ヤングチャンピオン
Champion RED|チャンピオンRED
Monthly Shounen Champion|月刊少年チャンピオン
Shounen Gangan|少年ガンガン|Monthly Shonen Gangan|소년 강강
Gangan Online|ガンガンONLINE
Gangan Joker|ガンガンJOKER
Young Gangan|ヤングガンガン|영 강강
Big Gangan|ビッグガンガン
G Fantasy|Gファンタジー
Manga UP!|マンガUP!
Monthly Shounen Ace|月刊少年エース|Shonen Ace|소년 에이스
Young Ace|ヤングエース|영 에이스
Young Ace UP|ヤングエースUP
Dragon Age|ドラゴンエイジ|Monthly Dragon Age
Dengeki Daioh|電撃大王|Monthly Comic Dengeki Daioh
Dengeki G's Comic|電撃G'sコミック
Dengeki Maoh|電撃マオウ
Comic Alive|コミックアライブ|Monthly Comic Alive
Comic Gene|コミックジーン|Monthly Comic Gene
Comp Ace|コンプエース
Comic Walker|コミックウォーカー|ComicWalker|カドコミ
Harta|ハルタ|Fellows!
Aokishi|青騎士
Young Animal|ヤングアニマル|영 애니멀
Young Animal Arashi|ヤングアニマル嵐
Hana to Yume|花とゆめ|하나토유메|花与梦
LaLa|ララ|라라
LaLa DX|ララDX
Melody|メロディ
Bessatsu Margaret|別冊マーガレット|Betsuma|별책 마가렛
Margaret|マーガレット|마가렛
Ribon|りぼん|리본
Cookie|クッキー
Cocohana|ココハナ
You|YOU
Nakayoshi|なかよし|나카요시
Bessatsu Friend|別冊フレンド|Betsufure
Dessert|デザート
Kiss|Kiss
Be Love|BE・LOVE
Palcy|パルシィ
Ciao|ちゃお|챠오
Sho-Comi|少コミ|Shojo Comic|Shoujo Comic
Cheese!|Cheese!
Betsucomi|ベツコミ|Bessatsu Shoujo Comic
flowers|flowers|月刊flowers
Petit Comic|プチコミック
Asuka|あすか|月刊ASUKA
Princess|プリンセス|Monthly Princess
Mystery Bonita|ミステリーボニータ
Feel Young|フィール・ヤング
Young King|ヤングキング
Young King OURs|ヤングキングアワーズ
Manga Time Kirara|まんがタイムきらら|망가타임 키라라|芳文社Kirara
Manga Time Kirara Carat|まんがタイムきららキャラット
Manga Time Kirara Max|まんがタイムきららMAX
Manga Time Kirara Forward|まんがタイムきららフォワード
Comic Trail|コミックトレイル
Weekly Manga Times|週刊漫画TIMES
Manga Action|漫画アクション|Weekly Manga Action
Monthly Action|月刊アクション
Manga Goraku|漫画ゴラク|Weekly Manga Goraku
Comic Zenon|コミックゼノン|Monthly Comic Zenon
Comic Bunch|コミックバンチ|Monthly Comic @Bunch
Comic Garden|コミックガーデン|Monthly Comic Garden
Mag Garden|マッグガーデン
Comic Blade|コミックブレイド|MAGCOMI|マグコミ
Comic REX|コミックREX|Monthly Comic REX
Comic Valkyrie|コミックヴァルキリー
Comic Yuri Hime|コミック百合姫|Yuri Hime|百合姬
Comic Zero Sum|コミックゼロサム|Monthly Comic Zero Sum
Comic Beam|コミックビーム|Monthly Comic Beam
Comic Ryu|コミックリュウ
Comic Birz|コミックバーズ
Comic Meteor|コミックメテオ
Comic Earth Star|コミック アース・スター|Earth Star
Comic Gardo|コミックガルド
Comic Days|コミックDAYS
Monthly Comic Flapper|月刊コミックフラッパー|Comic Flapper
Ganma!|GANMA!
Garo|ガロ|Monthly Garo
Shueisha|集英社|슈에이샤|شويشا
Kodansha|講談社|고단샤|讲谈社|كودانشا
Shogakukan|小学館|쇼가쿠칸|小学馆|شوغاكوكان
Kadokawa|KADOKAWA|角川|角川書店|카도카와|كادوكاوا
Square Enix|スクウェア・エニックス|스퀘어 에닉스|سكوير إنكس
Hakusensha|白泉社|하쿠센샤
Akita Shoten|秋田書店|아키타 쇼텐|秋田书店
Futabasha|双葉社|후타바샤|双叶社
Houbunsha|芳文社|호분샤
Shounen Gahousha|少年画報社
Takeshobo|竹書房|竹书房
Coamix|コアミックス
Shinchosha|新潮社|신초샤
Ichijinsha|一迅社|이치진샤
Overlap|オーバーラップ
Hobby Japan|ホビージャパン
Libre|リブレ
Shodensha|祥伝社
Enterbrain|エンターブレイン
Media Factory|メディアファクトリー
ASCII Media Works|アスキー・メディアワークス
Frontier Works|フロンティアワークス
Naver Webtoon|네이버 웹툰|NAVER WEBTOON|WEBTOON|LINE Webtoon|نيفر ويبتون
KakaoPage|카카오페이지|Kakao Page
Kakao Webtoon|카카오웹툰|Daum Webtoon|다음 웹툰
Piccoma|ピッコマ|픽코마
Lezhin|레진코믹스|Lezhin Comics|レジンコミックス
Tappytoon|태피툰
Tapas|타파스
Ridibooks|리디북스|RIDI
Bomtoon|봄툰
Toomics|투믹스
D&C Media|디앤씨미디어|D&C Webtoon
Redice Studio|레드아이스 스튜디오|REDICE STUDIO
Haksan Publishing|학산문화사|Haksan
Daewon C.I.|대원씨아이|Daewon
Seoul Media Group|서울미디어코믹스|서울문화사
Bilibili Comics|哔哩哔哩漫画|Bilibili Manga
Tencent Comics|腾讯动漫|AC.QQ
Kuaikan Manhua|快看漫画|快看
Viz Media|VIZ
Yen Press|Yen Press
Seven Seas|Seven Seas Entertainment
Dark Horse|Dark Horse Comics
Kodansha USA|Kodansha Comics
MANGA Plus|MANGA Plus by Shueisha`;
export const MAGAZINES: readonly (readonly string[])[] = LIST.trim().split('\n').map((l) => l.split('|'));
/** From here on they are houses and shops, not magazines. */
export const HOUSES_FROM = MAGAZINES.findIndex((m) => m[0] === 'Shueisha');
