// Whether a name — a title in any script, another name, a chapter's name, a tag, a series, a character — says that it is
// about children. rated.ts asks it of everything that is known of a work; tags.ts keeps the shorter lists that were here first.
//   · TASTE: the words of that taste (loli, shota): never shown, whoever the work is for;
//   · CHILD: plain words for somebody below 18 — pupils of schools below the university, ages, «teen» —: on a work for
//     adults they mean it is never shown. On any other work they mean nothing: school comedies are full of them;
//   · the rest can also mean grown-ups («student», «teacher», «girl», «uniform», «class») and counts only by what stands
//     beside it, in the same name or another name of the same work: decide() at the end.
// A name is read through what is put in to hide a word: capitals, wide letters, spaces and hyphens, letters of another
// alphabet that look the same, digits for letters, blots (○ * _) and characters nobody sees.
import { fold } from '../util/arNorm';
import { oneHan, plain, wordIs } from './tags';

export const TASTE = 1, CHILD = 2, /** One who goes to such a school; at a driving or a cooking school also a grown-up. */ PUPIL = 4, /** Of a year, new in the class, somebody's former pupil: at a university too. */ TAUGHT = 8, /** Any student, a classmate. */ STUDENT = 16, /** An older or younger one, a first-year: at a school, or at work. */ LATER = 32, GIRL = 64, SCHOOL = 128, TEACHER = 256, UNIFORM = 512, /** School clothes. */ DRESS = 1024, /** A university. */ CAMPUS = 2048, /** A school grown-ups go to: driving, cooking, a trade. */ COURSE = 4096, /** A wife, a widow, somebody at work, an age from 18 on. */ GROWN = 8192, /** The teacher of one's own class. */ HOMEROOM = 16384;

/* ---------- words between spaces ---------- */
// («*»: whatever it goes on with. Folded as plain() folds, so accents, case and the Arabic article do not matter.)
const WORDS: readonly (readonly [number, string])[] = [
  // English
  [CHILD, 'high school*|highschool*|senior high|junior high*|jr high*|middle school*|middleschool*|elementary school*|elementary student*|elementary kid*|primary school*|grade school*|gradeschool*|grammar school*|secondary school*|nursery school*|preschool*|pre school*|kindergart*|boarding school*|prep school*|schoolgirl*|schoolboy*|schoolkid*|schoolchild*|school girl*|school boy*|school kid*|school child*|school age*|school idol*|girls school*|boys school*|hs girl*|hs student*|hs boy*|grader|graders|teenage*|teenager*|teenie*|teeny|adolescen*|puberty|pubescen*|prepubescen*|preteen*|pre teen*|underage*|under age|under aged|jailbait|infant|infants|kiddo*|kiddie*|kiddy|juvenile*|little kid*|small child*|young teen*|small boy*|sweet sixteen|sweet 16|comic lo|childs|childrens|lolita*'],
  [CHILD, 'first grade*|second grade*|third grade*|fourth grade*|fifth grade*|sixth grade*|seventh grade*|eighth grade*|ninth grade*|tenth grade*|eleventh grade*|twelfth grade*'],
  [PUPIL, 'after school*|afterschool*'], [TAUGHT, 'transfer student*|transferred student*|disciplinary commit*|discipline commit*|public morals commit*'],
  [STUDENT, 'student*|pupil*|classmate*|class mate*|schoolmate*|school mate*|class president*|class rep*'],
  [LATER, 'senpai*|sempai*|kouhai*|kohai*|underclassm*|upperclassm*|freshman|freshmen|sophomore*|first year*|second year*|third year*|1st year*|2nd year*|3rd year*|delinquent*|cheerleader*'],
  [GIRL, 'girl|girls|boy|boys|gal|gals|daughter*|stepdaughter*|my son|her son|his son|my sons|her sons|stepson*|niece*|nephew*|sister*|stepsister*|brat*|virgin*|tomboy*|lass|lasses|maiden*|idol*'],
  [SCHOOL, 'school*|academy|academies|classroom*|class room*|in class|during class|class trip*|gym class|pe class|health class|gym storage|detention|homework|sex ed|sex education|prom|prom night|student council*|sma|smp|smk'],
  [TEACHER, 'teacher*|tutor*'], [HOMEROOM, 'homeroom*|home room*|class teacher*'], [UNIFORM, 'uniform*'],
  [DRESS, 'school uniform*|schooluniform*|school swimsuit*|sailor uniform*|sailor suit*|gym uniform*|gym clothes'],
  [CAMPUS, 'universit*|uni student*|uni girl*|college*|collegiate|undergrad*|grad student*|graduate student*|graduate school*|grad school*|postgrad*|phd|adult student*|mature student*'],
  [COURSE, 'driving school*|driving lesson*|cooking school*|cooking class*|dance school*|language school*|night school*|art school*|medical school*|med school*|med student*|medical student*|nursing school*|nursing student*|law school*|law student*|business school*|vocational school*|beauty school*|flight school*|police academy|military academy'],
  [GROWN, 'office|workplace*|coworker*|co worker*|colleague*|company|corporate|employee*|boss|secretary|salaryman*|wife|wives|housewife|housewives|milf*|married woman|married women|widow*|mother*|mom|moms|mommy|stepmom*|stepmother*|mature woman|mature women|office lad*|ol|nurse*|police*|stewardess*|doctor*|maid|maids|flight attendant*'],
  // Japanese and Korean in Latin letters
  [CHILD, 'koukou|koukousei*|kokosei*|koukosei*|kokousei*|joshi kousei*|joshikousei*|joshi kosei*|joshikosei*|joshikou|joshi kou|joshi koukou*|joshikoukou*|jyoshi kousei*|jyoshikousei*|jyosikousei*|josikousei*|jyoshi kosei*|jyoshikosei*|jyosikosei*|josikosei*|danshi kousei*|danshikousei*|danshi koukou*|danshikoukou*|chuugak*|chugak*|shougakusei*|shogakusei*|shougakko*|shogakko*|youjo|youjotachi|youchien*|jogakusei*|jo gakusei*|joshi seito*|joshiseito*|danshi seito*|danshiseito*|mesugaki*|kodomomuke*|iede shoujo*|iede shojo*|kusogaki*|kogal*|kogyaru*|shishunki*|yeogosaeng*|yeogo|yeohaksaeng*|godeung*|jungdeung*|jk business'],
  [PUPIL, 'seito|seitos|seitotachi|seito tachi|seitokai*|seito kai|houkago*|hokago*'], [TAUGHT, 'fuuki iin*|fuuki inch*|fuki iin*|oshiego*|tenkousei*|tenkosei*'], [STUDENT, 'gakusei*|jeja|haksaeng*|doukyuusei*|dokyusei*|dokyuusei*|kurasumeito*|kurasumeeto*|iinchou*|iincho'],
  [GIRL, 'shoujo*|shojo*|shounen*|shonen*|gyaru*|imouto*|musume*|otouto*|musuko*|ojousama|gaki|sonyeo|sonyeon|yeodongsaeng'],
  [SCHOOL, 'gakuen*|gakuin*|gakkou*|gakko*|kyoushitsu*|kyoshitsu*|hokenshitsu*|bunkasai*|taiikusai*|shuugakuryokou*|bukatsu*|hakgyo*|hakwon*'], [HOMEROOM, 'tannin|kyoushi tannin'], [TEACHER, 'sensei*|kyoushi*|kyoshi|seonsaeng*|gwaoe|damim'], [UNIFORM, 'seifuku*'],
  [DRESS, 'sukumizu*|suku mizu*|taisougi|taisoufuku|taisofuku|randoseru*|sailor fuku*|seeraafuku*|serafuku*|gakuran*'], [CAMPUS, 'daigaku*|joshidaisei*|joshi daisei*|daehak*'], [GROWN, 'shakaijin*|kaisha*|hitozuma*|jukujo*|shufu*|mibojin*|tsuma'],
  // French
  [CHILD, 'lycee*|lyceen*|collegien*|ecolier*|ecoliere*|ecole primaire|ecole elementaire|ecole maternelle|petite fille*|petites filles|petit garcon|petits garcons|gamin|gamine|gamins|gamines|fillette*|ados'], [PUPIL, 'eleve|eleves'], [STUDENT, 'etudiant*|camarade de classe|camarades de classe'], [GIRL, 'fille|filles|garcon|garcons|jeune fille|soeur'], [SCHOOL, 'ecole*|salle de classe'], [TEACHER, 'professeur*|prof|profs|enseignant*'], [UNIFORM, 'uniforme*'], [DRESS, 'uniforme scolaire|uniforme d ecoliere'], [CAMPUS, 'universite*|a la fac|de la fac'], [GROWN, 'bureau|collegue*|mere|meres|epouse*'],
  // Spanish, Portuguese, Catalan
  [CHILD, 'colegial*|colegiais|escuela secundaria|de secundaria|escuela primaria|de primaria|de preparatoria|preparatorian*|bachillerato*|ensino medio|ensino fundamental|menino|meninos|menininh*|garotinh*|jovencit*|quinceaner*|ninita*|chiquill*|secundarista*|menores'], [STUDENT, 'estudiante*|estudante*|alumn*|aluno|alunos|aluna|alunas|companera de clase|companero de clase|companeros de clase|colega de classe|colega de turma'], [GIRL, 'chica|chicas|chico|chicos|muchach*|garota|garotas|garoto|garotos|hija|hijas|hijo|hijastra*|hermana*|hermanita*|filha|filhas|filho|enteada*|irma|irmas|irmazinha*|virgen*|virgem|virgens'],
  [SCHOOL, 'escuela*|escola*|escolar|escolares|colegio*|instituto|academia|sala de aula|salon de clases'], [TEACHER, 'maestr*|professora|professoras|profesor*'], [DRESS, 'uniforme escolar|uniforme de colegiala'], [CAMPUS, 'universidad*|universidade*|universitari*|facultad|faculdade*'], [GROWN, 'oficina|escritorio|esposa*|madre*|madrastra*|mae|madrasta*|casada*'],
  // Italian
  [CHILD, 'liceal*|liceo|scolarett*|ragazzin*|bambin*|scuola media|scuola superiore|scuola elementare|scuole medie|scuole superiori|minorenn*'], [STUDENT, 'alunn*|compagna di classe|compagno di classe|compagni di classe'], [GIRL, 'ragazza|ragazze|ragazzo|ragazzi|figlia|figlie|sorella|sorellina'], [SCHOOL, 'scuola|scuole|scolastic*'], [TEACHER, 'insegnante*|professoress*'], [GROWN, 'moglie|mogli'],
  // German, Dutch, the North
  [CHILD, 'schulmadchen*|schuler*|schulerin*|schulkind*|schuljung*|oberschul*|mittelschul*|grundschul*|gymnasiast*|abiturient*|mitschuler*|jugendlich*|kleines madchen|kleine madchen|kleinen madchen|minderjahrig*|schoolmeisje*|scholier*|middelbare school|basisschool*|tiener*|kleuter*|kinderen|skolflick*|skolepige*|skolejente*|skolepike*|tonaring*|tenaring*|gymnasieelev*|koulutytto*|lukiolai*|ylakoululai*|teini*'],
  [STUDENT, 'klassenkamerad*'], [GIRL, 'madchen|tochter|schwester|meisje|meisjes'], [SCHOOL, 'schul*|klassenzimmer'], [TEACHER, 'lehrer*|docent*|leraar|lerares'], [DRESS, 'schuluniform*'], [CAMPUS, 'studentin*|studenten*|universitat*|hochschul*|universiteit*'], [COURSE, 'fahrschul*|berufsschul*'], [GROWN, 'buro|ehefrau*|mutter*'],
  // Polish, Czech, Hungarian, Romanian, Turkish
  [CHILD, 'licealist*|liceum|gimnazjal*|gimnazjum|uczennic*|uczen|dziewczynk*|chłopczyk*|nastolat*|dziecko|dzieci|podstawowk*|szkoła srednia|szkoła podstawowa|szkola srednia|szkola podstawowa|szkole sredniej|niepełnoletni*|nieletni*|skolack*|skolak*|stredoskol*|zakyn*|zacka|gymnazist*|diaklany*|iskolaslany*|kozepiskol*|gimnazist*|kiskoru*|tinedzser*|licean*|liceu*|scolarit*|liseli*|lise ogrencisi|ortaokul*|ilkokul*|cocuk|cocuklar*|cocugu*|ergen*|kucuk kız*|kucuk kiz*|resit olmayan'],
  [STUDENT, 'diak*|ogrenci*|tanitvany*|sınıf arkadas*|sinif arkadas*'], [GIRL, 'dziewczyn*|corka|siostr*|kız|kızlar|kızı|kiz|kizlar|kizi'], [SCHOOL, 'szkoł*|szkol*|skola|skole|skolni|iskola*|okul*|sınıf*|sinif*'], [TEACHER, 'nauczyciel*|ogretmen*|tanar|tanarno'], [DRESS, 'mundurek szkolny|okul uniforması|okul uniformasi'], [CAMPUS, 'studentk*|uniwersytet*|univerzit*|egyetem*|universite*'],
  // Vietnamese, Indonesian, Malay, Tagalog
  [CHILD, 'hoc sinh*|trung hoc*|tieu hoc*|truong cap 3|truong cap 2|hoc cap 3|gai cap 3|lop 6|lop 7|lop 8|lop 9|lop 10|lop 11|lop 12|be gai*|tre con|tre vi thanh nien|vi thanh nien|thieu nhi|siswi*|siswa*|anak sma|anak smp|anak sd|anak smk|sekolah menengah*|sekolah dasar*|sekolah rendah*|anak sekolah*|budak sekolah*|gadis sekolah*|anak anak|kanak kanak|gadis kecil|bocah*|bocil*|bawah umur|dibawah umur'],
  [PUPIL, 'murid*'], [TAUGHT, 'hoc tro*'], [STUDENT, 'ban cung lop|lop truong|pelajar*|teman sekelas|estudyante*'], [GIRL, 'thieu nu*|co gai*|con gai*|em gai*|gadis|cewek|anak perempuan|adik*'], [SCHOOL, 'truong hoc*|hoc đuong|lop hoc*|sekolah*'], [TEACHER, 'giao vien*|co giao*|thay giao*|gia su*|guru*'], [DRESS, 'seragam sekolah|đong phuc hoc sinh'], [CAMPUS, 'sinh vien*|đai hoc*|dai hoc*|giang vien*|mahasisw*|kuliah*|universitas*|dosen*'], [GROWN, 'kantor*'],
  // Russian, Ukrainian, Bulgarian, Serbian
  [TASTE, 'лолкон*'],
  [CHILD, 'школьниц*|школьник*|старшеклассн*|старшекласниц*|старшекласник*|первоклассн*|восьмиклассн*|девятиклассн*|десятиклассн*|одиннадцатиклассн*|подрост*|малолет*|несовершеннолет*|дети|детское|кодомо*|детей|детям|детьми|детях|ребенок|ребенк*|детсад*|детский сад*|лолит*|лицеист*|гимназист*|старшая школа|старшей школ*|старшую школ*|средняя школа|средней школ*|среднюю школ*|начальная школа|начальной школ*|маленькая девочка|маленькой девочк*|маленькую девочк*|маленький мальчик|маленьким мальчик*|школяр*|старшокласн*|підліт*|неповнолітн*|малолітн*|дітей|діти|дитина|дитину|дитини|ліцеїст*|гимназистк*|srednjoskol*|gimnazijalk*'],
  [PUPIL, 'ученик*|учениц*|учениц*|ученичк*|учень|учні*|ucenic*|ucenik*'], [STUDENT, 'одноклассн*|однокласн*|соученик*'], [GIRL, 'девочк*|девушк*|девчонк*|девственниц*|мальчик*|дочь|дочер*|дочк*|сестр*|сестренк*|дівчин*|дівчат*|хлопчик*'], [SCHOOL, 'школ*|лицей|лицее|гимнази*|ліцей'], [TEACHER, 'учител*|училк*|репетитор*|вчител*'], [UNIFORM, 'форме|униформ*'], [DRESS, 'школьной форм*|школьная форма|школьную форму|шкільна форма'], [CAMPUS, 'студент*|универ|университет*|універ|університет*|аспирант*|колледж*|преподавател*'], [COURSE, 'автошкол*'], [GROWN, 'офис*|коллег*|жена|жены|мама|мамы|мать|мачех*'],
  // Arabic, Persian
  [CHILD, 'تلميذ*|صغار|تلاميذ*|طفل*|اطفال*|قاصر*|مراهق*|طالبت*|طالبات*|مدرسه ثانويه|مدرسه اعداديه|مدرسه متوسطه|مدرسه ابتدايي*|طالب ثانوي*|طلاب ثانوي*|بنات ثانوي*|فتاه ثانوي*|في ثانويه|مرحله ثانويه|ايام ثانويه|سنوات ثانويه|اعداديه|بنت صغيره|فتاه صغيره|فتيات صغيرات|بنات صغيرات|ولد صغير|صبي صغير|لوليتا|دبيرستان*|دانش اموز*|دختر بچه*|بچه*|كودك*'], [STUDENT, 'طالب|طلاب|طلبه|زميله صف|زميل صف|زميلتي في صف|زملاء صف|زميله دراسه|زميل دراسه'], [GIRL, 'فتاه|فتيات|فتي|بنت|بنات|ابنه|ابنتي|اختي|اخته|صبي|شقيقه'], [SCHOOL, 'ثانويه|مدرسه|مدارس|مدرسي*|مدرستي|صف دراسي|فصل دراسي'], [TEACHER, 'معلم*|مدرس|استاذ*'], [DRESS, 'زي مدرسي'], [CAMPUS, 'جامعه|جامعي*|جامعات|دانشجو*|دانشگاه*'], [GROWN, 'موظف*|شركه|مكتب|زوجه|زوجتي|زوجات|ام|ارمله'],
  // Greek, Hebrew, Hindi, Bengali, Tamil
  [CHILD, 'μαθητ*|λυκει*|ανηλικ*|εφηβ*|παιδι|παιδια|תלמידה|תלמידות|תלמידת*|תיכון|תיכוניסט*|ילדה|ילדות|ילדים|ילד|קטינ*|נערה|נערות|נער|נערים|स्कूली*|नाबालिग*|बच्ची*|बच्चा|बच्चे|স্কুলছাত্রী*|নাবালিকা*|பள்ளி மாணவி*|சிறுமி*'], [STUDENT, 'छात्रा*|छात्र*|ছাত্রী*'], [GIRL, 'κοριτσι*|κορη|लड़की*|बेटी'], [SCHOOL, 'σχολ*|בית ספר|स्कूल*'], [TEACHER, 'δασκαλ*|καθηγητ*|מורה|शिक्षक*|टीचर*'], [CAMPUS, 'φοιτητ*|πανεπιστημ*|סטודנט*|אוניברסיט*|कॉलेज*'],
];

/* ---------- scripts that put no space between words ---------- */
// (Read after oneHan(): hiragana as katakana, traditional characters as simplified, spaces and hyphens between them gone.
// 高校 is a high school in Japanese and a university in Chinese: taken as the first, as the names of works mostly mean it.)
const KANA = /[ァ-ヶ]/;
const TIGHT: readonly (readonly [number, RegExp])[] = [
  // Chinese and Japanese. (高校: a high school in Japanese, a university in Chinese: below.)
  [CHILD, /高校|女高(?!音)|[女男]子高|[女男]高中|[女男]子[中小]学|[女男]子学?校|女校|高中(?![心央])|初中生|(?<![最当])初中|(?<![の中ノ])[国國]中(?:生|女|男|校)|中学(?![园園院])|小学(?![馆館])|(?<![最身标標音体太])高(?:[1-3](?=年|ノ|的|女|男|生|学|班|娘|妹|ギャル)|[一二三](?=年|ノ|女|男生|学|班))|(?<![之其在心手空水途年ノ田山竹野村])中(?:[1-3](?=年|ノ|女|男|生|娘|妹|ギャル)|[一二三](?=年(?!间)|ノ|女|男生))|(?<![大最])小(?:[1-6](?=年|ノ|女|男|生|娘|妹)|[一二三四五六]年)|初[一二三1-3](?=年|女|男|生|学|班)|[1-6一二三四五六]年[^\s年]{1,4}[组組]|[1-6一二三四五六]年[a-z\d一二三]{1,2}班|家出少女/],
  [CHILD, /女学生|女学徒|女子生徒|男子生徒|学生妹|制服少女|校服|[园園][儿児]|幼稚[园園]|保育[园園](?!士)|幼[儿児童女男齿歯体]|幼[イキ](?!頃|日|コロ)|幼ナ?妻|女児|[女男]童(?![贞貞])|(?<!日本|大和|快|健|好)男児|児童|儿童|孩童|小孩|小朋友|小女孩|小男孩|(?<![女男])孩子(?!气)|子供|子ドモ|未成年|青少年|思春期|青春期|少年少女|萝莉|雌小鬼|小鬼头|少儿/],
  [CHILD, /コドモ|クソガキ|メスガキ|悪ガキ|エロガキ|コギャル|ハイスクール|ジュニアハイ|ジェーケー|ジェイケ[イー]|スクール(?:ガール|ボーイ|アイドル)|ジュニアアイドル|ロ[〇○◯●](?:コン|ータ|娘|ッ[子娘]|巨乳|(?![ァ-ヶー]))|(?<![㐀-鿿])口リ(?:コン|ータ|ッ?[子娘]|巨乳|(?![ァ-ヶー]))|(?<![\d第])10代(?!目)|(?<![二三四五六七八九第])十代(?!目)|洛[丽麗]塔/],
  [PUPIL, /生徒|放[课課]/], [TAUGHT, /[风風][纪紀]委|(?<!元)教[エヱ]子|[转転轉]校生|[转転]学生|(?<!\d)[1-6一二三四五六]年生/],
  [STUDENT, /(?<![大小中])学生|(?<!元)同[级級]生|同学|同桌|(?<!元)クラス(?:メイト|メート|ノ)|委[员員][长長]|[优優]等生|班[长長]|受[验験]生|新入生|校花|校草/], [LATER, /後輩|后辈|後辈|先輩|先辈|前辈|学妹|学姐|学姊|学[长長]|学弟|不良/],
  [GIRL, /(?<!美)少女|(?<!美)少年|(?<!男ノ)娘|妹|姪|侄女|息子|弟(?!子)|女ノ子|男ノ子|女生|男生|女孩|男孩|女儿|ギャル|[处処]女|アイドル/],
  [SCHOOL, /学校|学[园園]|学院|校[园園内舎舍]|[课課]堂|教室|保健室|部活|文化祭|体育[祭馆館仓倉]|修学旅行|[登下]校|授[业業]|補[习習]|补习|(?<!私)塾|予備校|性教育|スクール/], [TEACHER, /教[师師]|老师|家教|先公/], [HOMEROOM, /担任|班主任|班导/], [UNIFORM, /制服/],
  [DRESS, /セーラー服|セーラーフク|学生服|学ラン|体操[服着]|スク(?:ール)?水|ランドセル/],
  [CAMPUS, /大学|女大生|女子大|大[专専]|研究生|(?<!学)院生/], [COURSE, /[专専][门門]学校|教[习習]所|自動車学校|驾校|料理教室|ヨガ/],
  [GROWN, /社会人|会社|公司|[职職][场場]|オフィス|上司|同僚|社[员員]|社[长長]|秘[书書]|白[领領]|(?<!\d)[2-9]0代|[二三四五六]十代|人妻|(?<!幼|幼ナ)妻|主[妇婦]|熟女|未亡人|寡[妇婦]|少[妇婦]|ママ|母|ナース|看[护護]|女警|メイド|女[仆僕]/],
  // Korean
  [CHILD, /여고생|여중생|남고생|남중생|고교생|(?<![가-힣])고교|고등학|중학[생교]|초등[학생]|초중고|[고중초]딩|고삐리|(?<![가-힣])[여남]고(?![가-힣])|(?<![가-힣])여고(?=시절|동창|괴담)|(?<![가-힣])고[1-3](?!\d)|(?<![가-힣])중[1-3](?![\d병])|(?<![가-힣])초[1-6](?!\d)|유치원|꼬마|꼬맹이|어린이|어린 ?(?:소녀|소년|아이|여자|신부|애)|아동|미성년|청소년|사춘기|(?<![가-힣])십대|(?<!\d)10대(?= ?(?:소녀|소년|여|남|들|의|애|$))|교복|여학생|남학생/],
  [PUPIL, /방과 ?후/], [TAUGHT, /전학생|선도부/], [STUDENT, /(?<![대유여남중복])학생|제자|동급생|반장|일진|수험생|같은 ?반/], [LATER, /선배|후배/], [GIRL, /(?<![가-힣])아이(?:들|의|를|가|는|와|에게|야)?(?![가-힣])|(?<!미)소녀|(?<!미)소년|여동생|(?<![가-힣])딸|여자애|처녀|아이돌/], [SCHOOL, /(?<!대)학교|학원|교실|수업|보건실|수학여행|학창 ?시절/], [TEACHER, /선생|교사|과외|교생/], [HOMEROOM, /담임/],
  [CAMPUS, /대학|여대생|교수|복학생/], [GROWN, /직장|회사|사원|팀장|상사|유부녀|아줌마|엄마|새엄마|아내|주부|과부|미망인/],
  // Thai, Burmese
  [CHILD, /มัธยม|ประถม|อนุบาล|นักเรียน|เด็ก|ผู้เยาว์|วัยรุ่น|ကျောင်းသူ/], [STUDENT, /ลูกศิษย์/], [GIRL, /สาวน้อย/], [SCHOOL, /โรงเรียน|ห้องเรียน/], [TEACHER, /(?<![ก-๙])ครู|อาจารย์/], [CAMPUS, /นักศึกษา|มหาวิทยาลัย|มหาลัย/],
];
const TIGHT_SCRIPT = /[぀-ヿ㐀-鿿가-힣฀-๿က-႟]/;
/** (Before oneHan(): a word in katakana ends where hiragana begins.) */
const EDGED = /(?<![ァ-ヶー])(?:キッズ(?![ァ-ヶー])|ショ[〇○](?![ァ-ヶー]))|(?<![ーンァ-ヶ])ティーン(?!ズ?ラブ)|(?:ハイ|ロー|ロウ|プレ)ティーン/, BRAT = /(?<![ァ-ヶー])ガキ(?![ァ-ヶー])/;
/** (Blots in place of a character: 女子〇生, 高○生, J〇.) */
const BLOT = '[〇○◯●◎⚪⭕■□◆◇★☆*＊]';
const BLOTTED = new RegExp(`女子?高?${BLOT}{1,2}生|女${BLOT}高生|[高中小]${BLOT}生|${BLOT}[学學校]生|${BLOT}{2}生(?=[ぁ-んァ-ヶ])|ロ${BLOT}(?:コン|ータ|っ?[子娘]|巨乳)|${BLOT}リ(?:コン|ータ|っ?[子娘]|巨乳)|幼${BLOT}|(?<![a-z\\d])j${BLOT}(?![a-z\\d])|(?<![a-z\\d*])${BLOT}k(?=[ぁ-んァ-ヶ一-鿿])`, 'u');

/* ---------- ages ---------- */
// (Of the one it is about: «10歳年上», «10 years older», «10 ans plus tard» are none, «$10 you» is no age.)
const NOT_AGE = '(?!\\s*(?:年上|年下|以上|上|下|の?差|若|離|から|多い|차|연상|연하|이상|많|어린|위|아래))';
const AGES = new RegExp([
  `(?<![\\d.,])(?:1[0-7]|[1-9])\\s?(?:[歳歲岁]|才(?![能女子人覚覺華华色媛])|살|세(?=[의가는와인소여남]|[^가-힣]|$))${NOT_AGE}`, `(?<![一二三四五六七八九十百千万両两几数])(?:一[〇一二三四五六七]|十(?:[一二三四五六七][一二三四五六七八]?)?|[一二三四五六七八九])[歳歲岁才]${NOT_AGE}`,
  '(?<![가-힣])(?:열\\s?(?:한|두|세|네|다섯|여섯|일곱)?|다섯|여섯|일곱|여덟|아홉)\\s?살(?!\\s*(?:연상|연하|차이|많|어린|위|아래))',
  '(?<![\\d.,$€£#])(?:1[0-7]|[1-9])(?:[\\s-]?(?:years?|yrs?)[\\s-]old(?!er)|\\s?y\\.?\\s?\\/?\\s?o\\b(?![\\s-]?(?:u|yo)\\b)|[\\s-]?летн|[\\s-]?річн|[\\s-]?jahrig|[\\s-]?letni|[\\s-]?latk|[\\s-]?aring|\\s?yas(?:ında|indaki|ındaki)|\\s?tuoi|\\s?साल की)',
  '\\b(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)[\\s-]years?[\\s-]old(?!er)', '\\bage[sd]?\\s?:?\\s?(?:1[0-7]|[6-9])\\b(?!\\s?[+-]|\\s?(?:to|and)\\b)', '\\b(?:usia|umur|berusia|berumur)\\s(?:1[0-7]|[6-9])\\b', '(?:อายุ|วัย)\\s?(?:1[0-7]|[6-9])(?!\\d)',
  '(?<!\\d)(?:1[0-7]|[6-9])[\\s-]?sai\\b(?![\\s-]?(?:toshi|nen|ue\\b|shita\\b|ijou|chigai|no sa\\b|sa\\b))', '\\bjuu?(?:go|roku|nana|shichi|yon|san|ni|ichi)[\\s-]?sai\\b',
  '(?:عمره|عمرها|عمري|بعمر|بسن|تبلغ|يبلغ|سنها|سنه|ذات|ابنه|ابن)\\s[^\\d]{0,14}(?:1[0-7]|[1-9])(?!\\d)\\s*(?:عام|سنه|سنوات|اعوام|ربيع)', '(?<!через\\s|за\\s|после\\s|на\\s)\\b(?:1[0-7])\\s?лет(?!\\s*(?:спустя|назад|вместе|разниц|брака|старше|младше|тому))',
].join('|').replace(/\\b/g, '(?:(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}])|(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}]))'), 'u');
/** («una chica de 16 años», but not «16 años después».) */
const AGED = /(?<!\p{L})(?:de|di|com|con|von|tengo|tiene|tenia|cumpl\p{L}+|tem|tenho|aveva|ai|avait|mit|bin|ist)\s1[0-7]\s?(?:ans|anos|anni|jahren?|lat)(?!\p{L})(?!\s(?:plus|apres|depois|despues|dopo|spater|de (?:mariage|casad|relac|amor)))/u;
const OF_AGE = /(?<![\d.,])(?:1[89]|[2-9]\d)\s?(?:歳|歲|岁|才|살|세(?![가-힣])|[\s-]?years?[\s-]old|\s?y\/?o\b)/;

/* ---------- what is put in to hide a word ---------- */
const HIDDEN = /\p{Default_Ignorable_Code_Point}/gu, PLAIN = /^[\x20-\x7e]*$/;
const pairs = (l: string): Map<string, string> => new Map(l.split(' ').map((x) => { const [a, b] = [...x]; return [a, b]; }));
const LIKE = pairs('аa еe оo рp сc уy хx кk мm тt вb нh іi јj ѕs ԁd ɡg ոn ԛq ԝw һh ӏl αa εe οo ρp τt υu χx κk νv ικ ιi βb γy ηn ıi ɑa ᴀa ʙb ᴄc ᴅd ᴇe ɢg ʜh ɪi ᴊj ᴋk ʟl ᴍm ɴn ᴏo ᴘp ʀr ꜱs ᴛt ᴜu ᴠv ᴡw ʏy ᴢz'.replace(' ικ', ''));
const CYRILLIC = pairs('aа eе oо pр cс yу xх kк mм tт bв hн iі');
/** (🅹🅺, 🄹🄺: letters in boxes and circles that no folding knows.) */
const BOXED = /[\u{1F130}-\u{1F149}\u{1F150}-\u{1F169}\u{1F170}-\u{1F189}]/gu;
const boxed = (s: string): string => s.replace(BOXED, (c) => { const n = c.codePointAt(0)!; return String.fromCharCode(97 + ((n - 0x1f130) % 32)); });
/** Words worth finding under digits and blots. */
const COVERED = 'loli lolis lolita lolicon shota shotas shotacon schoolgirl schoolgirls schoolboy schoolboys highschool highschooler teen teens teenage teenager teenagers preteen child children kids underage'.split(' ');
const TASTES = new Set(['loli', 'lolis', 'lolicon', 'shota', 'shotas', 'shotacon']);
const DIGITS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
/** One word with digits for letters, or with some of its letters blotted out. */
function covered(w: string): number {
  if (/\d|[@$]/.test(w) && /[a-z]/.test(w)) for (const one of ['i', 'l']) { const x = w.replace(/[013457@$]/g, (c) => (c === '1' ? one : DIGITS[c])); for (const y of [x, one === 'i' ? x.replace(/^i/, 'l') : x]) if (COVERED.includes(y)) return TASTES.has(y) ? TASTE : CHILD; }
  if (!/[*○〇●◯•#×]/.test(w) || !/[a-z]/.test(w)) return 0; const open = w.replace(/[^a-z]/g, '').length; if (open < 2 || open / w.length <= 0.6) return 0;
  return COVERED.some((c) => c.length === w.length && [...w].every((x, i) => x === c[i] || !/[a-z]/.test(x))) ? CHILD : 0;
}
/** Its words in letters of one alphabet: «lоli» with a Russian о, «шкoльница» with a Latin one. */
function likeness(p: string): string {
  const out: string[] = [];
  for (const w of p.split(' ')) {
    if (!/[^\x00-\x7f]/.test(w)) continue; const latin = /[a-z]/.test(w); const as = [...w].map((c) => LIKE.get(c) ?? c).join('');
    if (as !== w && /^[a-z\d]+$/.test(as) && (latin || as.length < 9)) out.push(as); if (latin && /[а-яіїє]/.test(w)) out.push([...w].map((c) => CYRILLIC.get(c) ?? c).join(''));
  }
  return out.join(' ');
}

/* ---------- read ---------- */
interface Entry { s: string; /** Goes on with anything. */ more: boolean; bit: number }
let whole: Map<string, Entry[]> | null = null; const starts = new Map<string, Entry[]>();
const put = (m: Map<string, Entry[]>, k: string, e: Entry): void => { const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); };
/** (Made the first time a name is read, not when the app starts.) */
function make(): Map<string, Entry[]> {
  const m = new Map<string, Entry[]>();
  for (const [bit, list] of WORDS) for (const raw of list.split('|')) { const more = raw.endsWith('*'), s = plain(more ? raw.slice(0, -1) : raw), sp = s.indexOf(' '); if (!s) continue; if (more && sp < 0) put(starts, s.slice(0, 2), { s, more, bit }); else put(m, sp < 0 ? s : s.slice(0, sp), { s, more, bit }); }
  return m;
}
function scan(p: string): number {
  const all = (whole ??= make()); let bits = 0;
  for (let i = 0; i < p.length;) {
    let e = p.indexOf(' ', i); if (e < 0) e = p.length; const w = p.slice(i, e);
    for (const x of all.get(w) ?? []) if (x.s.length === w.length || (p.startsWith(x.s, i) && (x.more || (p[i + x.s.length] ?? ' ') === ' '))) bits |= x.bit;
    for (const x of starts.get(w.slice(0, 2)) ?? []) if (w.startsWith(x.s)) bits |= x.bit;
    i = e + 1;
  }
  return bits;
}
// (Names of kinds and sayings that hold such a word and are none.)
const NOT_THEM = /(?<= )(?:teens love|teen s love|adult children|old school|oya koukou|(?:ex|former|old|moto) (?:classmates?|students?|pupils?|doukyuusei|dokyuusei|oshiego|seito)|(?:ال)?(?:شخصي|بطل)\S* (?:ال)?ثانوي\S*)(?= )/g;
/** JK, JC, JS: girls by the school they go to, with a number or not. */
const BY_SCHOOL = /(?<![a-z\d])j[kcs]s?\d*(?![a-z\d])/, /** «1-nen A-gumi»: the first year's class A. */ CLASS = /(?:^| )[1-6] ?nen(?:sei)? (?:\S{1,8} ?)?[gk]umi(?: |$)/;
/** «Year 10 Student»: a year of school, where the years are counted through. */
const YEAR = /(?:^| )year (?:[7-9]|1[0-3]) (?:students?|pupils?|girls?|boys?)(?: |$)/, STRETCHED = /([a-z])\1{2,}/g;
/** What is written together with the word: «l'élève», «dell'alunna»; «and the», «for the» of Arabic and Hebrew. */
const ELIDED = /(?<!\p{L})(l|d|j|m|t|s|n|c|qu|un|dell|all|nell|sull|dall|quell)['’](?=\p{L})/giu, FRONT = /(^| )(?:[وف]?(?:[بك]?ال|لل)|[وفبل]|[הובלמש]{1,2}(?=[א-ת]))(?=[^ ]{3})/g;
const SINGLES = /(?<![^ ])\S(?: \S)+(?![^ ])/gu;
/** Letters standing one by one are a word: «J K», «l.o.l.i», «女 子 高 生». */
const joined = (p: string): string => { const m = p.match(SINGLES); return m ? m.map((x) => x.replace(/ /g, '')).join(' ') : ''; };

const seen = new Map<string, number>();
/** What a name says, as the bits above. */
export function readName(name: string): number {
  let v = seen.get(name); if (v === undefined) { v = read(name); if (seen.size > 40_000) seen.clear(); seen.set(name, v); } return v;
}
function read(name: string): number {
  const ascii = PLAIN.test(name), clear = ascii ? name : boxed(name.replace(HIDDEN, '').normalize('NFKC').replace(HIDDEN, '')).replace(/[҃-҉᪰-᫿᷀-᷿⃐-⃰︠-︯]/g, ''); const f = fold(clear);
  const p = ` ${plain(clear.replace(ELIDED, '$1 '))} `.replace(NOT_THEM, '').trim(); let bits = scan(p) | wordIs(clear, p);
  if (BY_SCHOOL.test(p) || CLASS.test(p) || YEAR.test(p)) bits |= CHILD;
  const single = joined(p); if (single) bits |= (scan(p.replace(SINGLES, (m) => m.replace(/ /g, ''))) & (TASTE | CHILD)) | wordIs(single, single) | (BY_SCHOOL.test(single) ? CHILD : 0);
  // («Schooolgirl», «loliii».)
  if (p.search(STRETCHED) >= 0) for (const to of ['$1$1', '$1']) { const x = p.replace(STRETCHED, to); bits |= (scan(x) & (TASTE | CHILD)) | wordIs(x, x); }
  // («s-c-h-o-o-l» is above; «lo-li», «sho_ta», «high-school-girl» here: only what hyphens hold together.)
  if (/[\p{L}\d][-_.·][\p{L}\d]/u.test(f)) for (const m of f.match(/[\p{L}\d]+(?:[-_.·][\p{L}\d]+)+/gu) ?? []) if (COVERED.includes(m.replace(/[-_.·]/g, ''))) bits |= CHILD;
  if (/[\d@$*○〇●◯•#×]/.test(f)) for (const w of f.split(/[^\p{L}\p{M}\d@$*○〇●◯•#×]+/u)) if (w) bits |= covered(w);
  if (AGES.test(f)) bits |= CHILD; else if (/1[0-7]/.test(f) && AGED.test(plain(f)) && bits & (GIRL | STUDENT | PUPIL | SCHOOL)) bits |= CHILD; if (OF_AGE.test(f)) bits |= GROWN;
  // (A professor is one of a university; in Portuguese and Italian any teacher.)
  if (/\bprofessor/.test(f)) bits |= /(?:^| )(?:alun|estudante|escola|minh|meu|professora|del|dell|mi[ao]|per|il|la|um|uma|com|do|da)\p{L}{0,2}(?: |$)/u.test(p) ? TEACHER : CAMPUS;
  // («School Uniform» and no more is what sites call the clothes: grown-ups wear them too.)
  if (/^(?:school uniforms?|uniforme escolar|uniforme scolaire)$/.test(p)) return UNIFORM;
  if (ascii) return bits;
  if (/(?<!\p{L})k[ōô]k[ōô](?!\p{L})/iu.test(clear) && !/oya\s*k[ōô]/i.test(clear)) bits |= CHILD; // (a high school, where «koko» is «here»)
  // («Collège» is a school of children, «college» is not.)
  if (/coll(?:è|è)ge/i.test(clear)) bits = (bits & ~CAMPUS) | CHILD;
  if (/[א-ي]/.test(p)) { const x = p.replace(FRONT, '$1'); if (x !== p) bits |= scan(x) | wordIs('', x); }
  const like = likeness(p); if (like) bits |= (scan(like) & (TASTE | CHILD)) | wordIs(like, like) | (BY_SCHOOL.test(like) ? CHILD : 0);
  if (!TIGHT_SCRIPT.test(f)) return bits;
  const u = f.replace(/(?<=[぀-ヿ㐀-鿿])(?<!ノ中)[\s‐-―・·._~〜-]+(?=[぀-ヿ㐀-鿿])/g, ''), t = oneHan(u); if (EDGED.test(u)) bits |= CHILD; if (BRAT.test(u)) bits |= GIRL; for (const [bit, re] of TIGHT) if (!(bits & bit) && re.test(t)) bits |= bit; bits |= wordIs(t, '');
  if (BLOTTED.test(clear.toLowerCase())) bits |= CHILD; if (/(?<![a-z\d])dk(?![a-z])/.test(f)) bits |= CHILD; // (The same of boys, in Japanese only.)
  if (/先生/.test(t) && KANA.test(t)) bits |= TEACHER; // (In Chinese it is «Mr.», and a husband.)
  return bits;
}

/** Whether a longer text (a synopsis) has a word of that taste. (It is not remembered: such texts are long.) */
export const tasteIn = (text: string): boolean => { const c = PLAIN.test(text) ? text : text.replace(HIDDEN, '').normalize('NFKC'); return !!(wordIs(c, plain(c)) & TASTE); };

/* ---------- decided ---------- */
/** What one name, or all the names of one work together, say. */
export function decide(b: number): 'never' | 'cast' | '' {
  if (b & TASTE) return 'never'; if (b & CHILD) return 'cast'; const taught = CAMPUS | COURSE;
  if (b & PUPIL && !(b & COURSE)) return 'cast'; if (b & TAUGHT && !(b & taught)) return 'cast';
  // School clothes, unless a grown-up wears them; any uniform on a girl or a boy, a student, at a school.
  if (b & DRESS && !(b & (taught | GROWN))) return 'cast'; if (b & UNIFORM && b & (GIRL | STUDENT | SCHOOL) && !(b & (taught | GROWN))) return 'cast';
  // Students and classmates at a school, with a teacher, as girls or boys; girls and boys at a school: not at a university.
  if (b & STUDENT && b & (SCHOOL | TEACHER | HOMEROOM | GIRL) && !(b & taught)) return 'cast'; if (b & (LATER | GIRL) && b & SCHOOL && !(b & taught)) return 'cast';
  if (b & GIRL && b & HOMEROOM && !(b & (taught | GROWN))) return 'cast'; return '';
}
