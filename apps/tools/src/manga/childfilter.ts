import { fold } from '../util/arNorm';
import type { SourceRef, Work, Young } from './types';

export const TASTE = 1, CHILD = 2, PUPIL = 4, TAUGHT = 8, STUDENT = 16, LATER = 32, GIRL = 64, SCHOOL = 128, TEACHER = 256, UNIFORM = 512, DRESS = 1024, CAMPUS = 2048, COURSE = 4096, GROWN = 8192, HOMEROOM = 16384;

const WORDS: readonly (readonly [number, string])[] = [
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
  [CHILD, 'koukou|koukousei*|kokosei*|koukosei*|kokousei*|joshi kousei*|joshikousei*|joshi kosei*|joshikosei*|joshikou|joshi kou|joshi koukou*|joshikoukou*|jyoshi kousei*|jyoshikousei*|jyosikousei*|josikousei*|jyoshi kosei*|jyoshikosei*|jyosikosei*|josikosei*|danshi kousei*|danshikousei*|danshi koukou*|danshikoukou*|chuugak*|chugak*|shougakusei*|shogakusei*|shougakko*|shogakko*|youjo|youjotachi|youchien*|jogakusei*|jo gakusei*|joshi seito*|joshiseito*|danshi seito*|danshiseito*|mesugaki*|kodomomuke*|iede shoujo*|iede shojo*|kusogaki*|kogal*|kogyaru*|shishunki*|yeogosaeng*|yeogo|yeohaksaeng*|godeung*|jungdeung*|jk business'],
  [PUPIL, 'seito|seitos|seitotachi|seito tachi|seitokai*|seito kai|houkago*|hokago*'], [TAUGHT, 'fuuki iin*|fuuki inch*|fuki iin*|oshiego*|tenkousei*|tenkosei*'], [STUDENT, 'gakusei*|jeja|haksaeng*|doukyuusei*|dokyusei*|dokyuusei*|kurasumeito*|kurasumeeto*|iinchou*|iincho'],
  [GIRL, 'shoujo*|shojo*|shounen*|shonen*|gyaru*|imouto*|musume*|otouto*|musuko*|ojousama|gaki|sonyeo|sonyeon|yeodongsaeng'],
  [SCHOOL, 'gakuen*|gakuin*|gakkou*|gakko*|kyoushitsu*|kyoshitsu*|hokenshitsu*|bunkasai*|taiikusai*|shuugakuryokou*|bukatsu*|hakgyo*|hakwon*'], [HOMEROOM, 'tannin|kyoushi tannin'], [TEACHER, 'sensei*|kyoushi*|kyoshi|seonsaeng*|gwaoe|damim'], [UNIFORM, 'seifuku*'],
  [DRESS, 'sukumizu*|suku mizu*|taisougi|taisoufuku|taisofuku|randoseru*|sailor fuku*|seeraafuku*|serafuku*|gakuran*'], [CAMPUS, 'daigaku*|joshidaisei*|joshi daisei*|daehak*'], [GROWN, 'shakaijin*|kaisha*|hitozuma*|jukujo*|shufu*|mibojin*|tsuma'],
  [CHILD, 'lycee*|lyceen*|collegien*|ecolier*|ecoliere*|ecole primaire|ecole elementaire|ecole maternelle|petite fille*|petites filles|petit garcon|petits garcons|gamin|gamine|gamins|gamines|fillette*|ados'], [PUPIL, 'eleve|eleves'], [STUDENT, 'etudiant*|camarade de classe|camarades de classe'], [GIRL, 'fille|filles|garcon|garcons|jeune fille|soeur'], [SCHOOL, 'ecole*|salle de classe'], [TEACHER, 'professeur*|prof|profs|enseignant*'], [UNIFORM, 'uniforme*'], [DRESS, 'uniforme scolaire|uniforme d ecoliere'], [CAMPUS, 'universite*|a la fac|de la fac'], [GROWN, 'bureau|collegue*|mere|meres|epouse*'],
  [CHILD, 'colegial*|colegiais|escuela secundaria|de secundaria|escuela primaria|de primaria|de preparatoria|preparatorian*|bachillerato*|ensino medio|ensino fundamental|menino|meninos|menininh*|garotinh*|jovencit*|quinceaner*|ninita*|chiquill*|secundarista*|menores'], [STUDENT, 'estudiante*|estudante*|alumn*|aluno|alunos|aluna|alunas|companera de clase|companero de clase|companeros de clase|colega de classe|colega de turma'], [GIRL, 'chica|chicas|chico|chicos|muchach*|garota|garotas|garoto|garotos|hija|hijas|hijo|hijastra*|hermana*|hermanita*|filha|filhas|filho|enteada*|irma|irmas|irmazinha*|virgen*|virgem|virgens'],
  [SCHOOL, 'escuela*|escola*|escolar|escolares|colegio*|instituto|academia|sala de aula|salon de clases'], [TEACHER, 'maestr*|professora|professoras|profesor*'], [DRESS, 'uniforme escolar|uniforme de colegiala'], [CAMPUS, 'universidad*|universidade*|universitari*|facultad|faculdade*'], [GROWN, 'oficina|escritorio|esposa*|madre*|madrastra*|mae|madrasta*|casada*'],
  [CHILD, 'liceal*|liceo|scolarett*|ragazzin*|bambin*|scuola media|scuola superiore|scuola elementare|scuole medie|scuole superiori|minorenn*'], [STUDENT, 'alunn*|compagna di classe|compagno di classe|compagni di classe'], [GIRL, 'ragazza|ragazze|ragazzo|ragazzi|figlia|figlie|sorella|sorellina'], [SCHOOL, 'scuola|scuole|scolastic*'], [TEACHER, 'insegnante*|professoress*'], [GROWN, 'moglie|mogli'],
  [CHILD, 'schulmadchen*|schuler*|schulerin*|schulkind*|schuljung*|oberschul*|mittelschul*|grundschul*|gymnasiast*|abiturient*|mitschuler*|jugendlich*|kleines madchen|kleine madchen|kleinen madchen|minderjahrig*|schoolmeisje*|scholier*|middelbare school|basisschool*|tiener*|kleuter*|kinderen|skolflick*|skolepige*|skolejente*|skolepike*|tonaring*|tenaring*|gymnasieelev*|koulutytto*|lukiolai*|ylakoululai*|teini*'],
  [STUDENT, 'klassenkamerad*'], [GIRL, 'madchen|tochter|schwester|meisje|meisjes'], [SCHOOL, 'schul*|klassenzimmer'], [TEACHER, 'lehrer*|docent*|leraar|lerares'], [DRESS, 'schuluniform*'], [CAMPUS, 'studentin*|studenten*|universitat*|hochschul*|universiteit*'], [COURSE, 'fahrschul*|berufsschul*'], [GROWN, 'buro|ehefrau*|mutter*'],
  [CHILD, 'licealist*|liceum|gimnazjal*|gimnazjum|uczennic*|uczen|dziewczynk*|chłopczyk*|nastolat*|dziecko|dzieci|podstawowk*|szkoła srednia|szkoła podstawowa|szkola srednia|szkola podstawowa|szkole sredniej|niepełnoletni*|nieletni*|skolack*|skolak*|stredoskol*|zakyn*|zacka|gymnazist*|diaklany*|iskolaslany*|kozepiskol*|gimnazist*|kiskoru*|tinedzser*|licean*|liceu*|scolarit*|liseli*|lise ogrencisi|ortaokul*|ilkokul*|cocuk|cocuklar*|cocugu*|ergen*|kucuk kız*|kucuk kiz*|resit olmayan'],
  [STUDENT, 'diak*|ogrenci*|tanitvany*|sınıf arkadas*|sinif arkadas*'], [GIRL, 'dziewczyn*|corka|siostr*|kız|kızlar|kızı|kiz|kizlar|kizi'], [SCHOOL, 'szkoł*|szkol*|skola|skole|skolni|iskola*|okul*|sınıf*|sinif*'], [TEACHER, 'nauczyciel*|ogretmen*|tanar|tanarno'], [DRESS, 'mundurek szkolny|okul uniforması|okul uniformasi'], [CAMPUS, 'studentk*|uniwersytet*|univerzit*|egyetem*|universite*'],
  [CHILD, 'hoc sinh*|trung hoc*|tieu hoc*|truong cap 3|truong cap 2|hoc cap 3|gai cap 3|lop 6|lop 7|lop 8|lop 9|lop 10|lop 11|lop 12|be gai*|tre con|tre vi thanh nien|vi thanh nien|thieu nhi|siswi*|siswa*|anak sma|anak smp|anak sd|anak smk|sekolah menengah*|sekolah dasar*|sekolah rendah*|anak sekolah*|budak sekolah*|gadis sekolah*|anak anak|kanak kanak|gadis kecil|bocah*|bocil*|bawah umur|dibawah umur'],
  [PUPIL, 'murid*'], [TAUGHT, 'hoc tro*'], [STUDENT, 'ban cung lop|lop truong|pelajar*|teman sekelas|estudyante*'], [GIRL, 'thieu nu*|co gai*|con gai*|em gai*|gadis|cewek|anak perempuan|adik*'], [SCHOOL, 'truong hoc*|hoc đuong|lop hoc*|sekolah*'], [TEACHER, 'giao vien*|co giao*|thay giao*|gia su*|guru*'], [DRESS, 'seragam sekolah|đong phuc hoc sinh'], [CAMPUS, 'sinh vien*|đai hoc*|dai hoc*|giang vien*|mahasisw*|kuliah*|universitas*|dosen*'], [GROWN, 'kantor*'],
  [TASTE, 'лолкон*'],
  [CHILD, 'школьниц*|школьник*|старшеклассн*|старшекласниц*|старшекласник*|первоклассн*|восьмиклассн*|девятиклассн*|десятиклассн*|одиннадцатиклассн*|подрост*|малолет*|несовершеннолет*|дети|детское|кодомо*|детей|детям|детьми|детях|ребенок|ребенк*|детсад*|детский сад*|лолит*|лицеист*|гимназист*|старшая школа|старшей школ*|старшую школ*|средняя школа|средней школ*|среднюю школ*|начальная школа|начальной школ*|маленькая девочка|маленькой девочк*|маленькую девочк*|маленький мальчик|маленьким мальчик*|школяр*|старшокласн*|підліт*|неповнолітн*|малолітн*|дітей|діти|дитина|дитину|дитини|ліцеїст*|гимназистк*|srednjoskol*|gimnazijalk*'],
  [PUPIL, 'ученик*|учениц*|учениц*|ученичк*|учень|учні*|ucenic*|ucenik*'], [STUDENT, 'одноклассн*|однокласн*|соученик*'], [GIRL, 'девочк*|девушк*|девчонк*|девственниц*|мальчик*|дочь|дочер*|дочк*|сестр*|сестренк*|дівчин*|дівчат*|хлопчик*'], [SCHOOL, 'школ*|лицей|лицее|гимнази*|ліцей'], [TEACHER, 'учител*|училк*|репетитор*|вчител*'], [UNIFORM, 'форме|униформ*'], [DRESS, 'школьной форм*|школьная форма|школьную форму|шкільна форма'], [CAMPUS, 'студент*|универ|университет*|універ|університет*|аспирант*|колледж*|преподавател*'], [COURSE, 'автошкол*'], [GROWN, 'офис*|коллег*|жена|жены|мама|мамы|мать|мачех*'],
  [CHILD, 'تلميذ*|صغار|تلاميذ*|طفل*|اطفال*|قاصر*|مراهق*|طالبت*|طالبات*|مدرسه ثانويه|مدرسه اعداديه|مدرسه متوسطه|مدرسه ابتدايي*|طالب ثانوي*|طلاب ثانوي*|بنات ثانوي*|فتاه ثانوي*|في ثانويه|مرحله ثانويه|ايام ثانويه|سنوات ثانويه|اعداديه|بنت صغيره|فتاه صغيره|فتيات صغيرات|بنات صغيرات|ولد صغير|صبي صغير|لوليتا|دبيرستان*|دانش اموز*|دختر بچه*|بچه*|كودك*'], [STUDENT, 'طالب|طلاب|طلبه|زميله صف|زميل صف|زميلتي في صف|زملاء صف|زميله دراسه|زميل دراسه'], [GIRL, 'فتاه|فتيات|فتي|بنت|بنات|ابنه|ابنتي|اختي|اخته|صبي|شقيقه'], [SCHOOL, 'ثانويه|مدرسه|مدارس|مدرسي*|مدرستي|صف دراسي|فصل دراسي'], [TEACHER, 'معلم*|مدرس|استاذ*'], [DRESS, 'زي مدرسي'], [CAMPUS, 'جامعه|جامعي*|جامعات|دانشجو*|دانشگاه*'], [GROWN, 'موظف*|شركه|مكتب|زوجه|زوجتي|زوجات|ام|ارمله'],
  [CHILD, 'μαθητ*|λυκει*|ανηλικ*|εφηβ*|παιδι|παιδια|תלמידה|תלמידות|תלמידת*|תיכון|תיכוניסט*|ילדה|ילדות|ילדים|ילד|קטינ*|נערה|נערות|נער|נערים|स्कूली*|नाबालिग*|बच्ची*|बच्चा|बच्चे|স্কুলছাত্রী*|নাবালিকা*|பள்ளி மாணவி*|சிறுமி*'], [STUDENT, 'छात्रा*|छात्र*|ছাত্রী*'], [GIRL, 'κοριτσι*|κορη|लड़की*|बेटी'], [SCHOOL, 'σχολ*|בית ספר|स्कूल*'], [TEACHER, 'δασκαλ*|καθηγητ*|מורה|शिक्षक*|टीचर*'], [CAMPUS, 'φοιτητ*|πανεπιστημ*|סטודנט*|אוניברסיט*|कॉलेज*'],
];

const KANA = /[ァ-ヶ]/;
const TIGHT: readonly (readonly [number, RegExp])[] = [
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
  [CHILD, /여고생|여중생|남고생|남중생|고교생|(?<![가-힣])고교|고등학|중학[생교]|초등[학생]|초중고|[고중초]딩|고삐리|(?<![가-힣])[여남]고(?![가-힣])|(?<![가-힣])여고(?=시절|동창|괴담)|(?<![가-힣])고[1-3](?!\d)|(?<![가-힣])중[1-3](?![\d병])|(?<![가-힣])초[1-6](?!\d)|유치원|꼬마|꼬맹이|어린이|어린 ?(?:소녀|소년|아이|여자|신부|애)|아동|미성년|청소년|사춘기|(?<![가-힣])십대|(?<!\d)10대(?= ?(?:소녀|소년|여|남|들|의|애|$))|교복|여학생|남학생/],
  [PUPIL, /방과 ?후/], [TAUGHT, /전학생|선도부/], [STUDENT, /(?<![대유여남중복])학생|제자|동급생|반장|일진|수험생|같은 ?반/], [LATER, /선배|후배/], [GIRL, /(?<![가-힣])아이(?:들|의|를|가|는|와|에게|야)?(?![가-힣])|(?<!미)소녀|(?<!미)소년|여동생|(?<![가-힣])딸|여자애|처녀|아이돌/], [SCHOOL, /(?<!대)학교|학원|교실|수업|보건실|수학여행|학창 ?시절/], [TEACHER, /선생|교사|과외|교생/], [HOMEROOM, /담임/],
  [CAMPUS, /대학|여대생|교수|복학생/], [GROWN, /직장|회사|사원|팀장|상사|유부녀|아줌마|엄마|새엄마|아내|주부|과부|미망인/],
  [CHILD, /มัธยม|ประถม|อนุบาล|นักเรียน|เด็ก|ผู้เยาว์|วัยรุ่น|ကျောင်းသူ/], [STUDENT, /ลูกศิษย์/], [GIRL, /สาวน้อย/], [SCHOOL, /โรงเรียน|ห้องเรียน/], [TEACHER, /(?<![ก-๙])ครู|อาจารย์/], [CAMPUS, /นักศึกษา|มหาวิทยาลัย|มหาลัย/],
];
const TIGHT_SCRIPT = /[぀-ヿ㐀-鿿가-힣฀-๿က-႟]/;
const EDGED = /(?<![ァ-ヶー])(?:キッズ(?![ァ-ヶー])|ショ[〇○](?![ァ-ヶー]))|(?<![ーンァ-ヶ])ティーン(?!ズ?ラブ)|(?:ハイ|ロー|ロウ|プレ)ティーン/, BRAT = /(?<![ァ-ヶー])ガキ(?![ァ-ヶー])/;
const BLOT = '[〇○◯●◎⚪⭕■□◆◇★☆*＊]';
const BLOTTED = new RegExp(`女子?高?${BLOT}{1,2}生|女${BLOT}高生|[高中小]${BLOT}生|${BLOT}[学學校]生|${BLOT}{2}生(?=[ぁ-んァ-ヶ])|ロ${BLOT}(?:コン|ータ|っ?[子娘]|巨乳)|${BLOT}リ(?:コン|ータ|っ?[子娘]|巨乳)|幼${BLOT}|(?<![a-z\\d])j${BLOT}(?![a-z\\d])|(?<![a-z\\d*])${BLOT}k(?=[ぁ-んァ-ヶ一-鿿])`, 'u');

const NOT_AGE = '(?!\\s*(?:年上|年下|以上|上|下|の?差|若|離|から|多い|차|연상|연하|이상|많|어린|위|아래))';
const AGES = new RegExp([
  `(?<![\\d.,])(?:1[0-7]|[1-9])\\s?(?:[歳歲岁]|才(?![能女子人覚覺華华色媛])|살|세(?=[의가는와인소여남]|[^가-힣]|$))${NOT_AGE}`, `(?<![一二三四五六七八九十百千万両两几数])(?:一[〇一二三四五六七]|十(?:[一二三四五六七][一二三四五六七八]?)?|[一二三四五六七八九])[歳歲岁才]${NOT_AGE}`,
  '(?<![가-힣])(?:열\\s?(?:한|두|세|네|다섯|여섯|일곱)?|다섯|여섯|일곱|여덟|아홉)\\s?살(?!\\s*(?:연상|연하|차이|많|어린|위|아래))',
  '(?<![\\d.,$€£#])(?:1[0-7]|[1-9])(?:[\\s-]?(?:years?|yrs?)[\\s-]old(?!er)|\\s?y\\.?\\s?\\/?\\s?o\\b(?![\\s-]?(?:u|yo)\\b)|[\\s-]?летн|[\\s-]?річн|[\\s-]?jahrig|[\\s-]?letni|[\\s-]?latk|[\\s-]?aring|\\s?yas(?:ında|indaki|ındaki)|\\s?tuoi|\\s?साल की)',
  '\\b(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)[\\s-]years?[\\s-]old(?!er)', '\\bage[sd]?\\s?:?\\s?(?:1[0-7]|[6-9])\\b(?!\\s?[+-]|\\s?(?:to|and)\\b)', '\\b(?:usia|umur|berusia|berumur)\\s(?:1[0-7]|[6-9])\\b', '(?:อายุ|วัย)\\s?(?:1[0-7]|[6-9])(?!\\d)',
  '(?<!\\d)(?:1[0-7]|[6-9])[\\s-]?sai\\b(?![\\s-]?(?:toshi|nen|ue\\b|shita\\b|ijou|chigai|no sa\\b|sa\\b))', '\\bjuu?(?:go|roku|nana|shichi|yon|san|ni|ichi)[\\s-]?sai\\b',
  '(?:عمره|عمرها|عمري|بعمر|بسن|تبلغ|يبلغ|سنها|سنه|ذات|ابنه|ابن)\\s[^\\d]{0,14}(?:1[0-7]|[1-9])(?!\\d)\\s*(?:عام|سنه|سنوات|اعوام|ربيع)', '(?<!через\\s|за\\s|после\\s|на\\s)\\b(?:1[0-7])\\s?лет(?!\\s*(?:спустя|назад|вместе|разниц|брака|старше|младше|тому))',
].join('|').replace(/\\b/g, '(?:(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}])|(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}]))'), 'u');
const AGED = /(?<!\p{L})(?:de|di|com|con|von|tengo|tiene|tenia|cumpl\p{L}+|tem|tenho|aveva|ai|avait|mit|bin|ist)\s1[0-7]\s?(?:ans|anos|anni|jahren?|lat)(?!\p{L})(?!\s(?:plus|apres|depois|despues|dopo|spater|de (?:mariage|casad|relac|amor)))/u;
const OF_AGE = /(?<![\d.,])(?:1[89]|[2-9]\d)\s?(?:歳|歲|岁|才|살|세(?![가-힣])|[\s-]?years?[\s-]old|\s?y\/?o\b)/;

const HIDDEN = /\p{Default_Ignorable_Code_Point}/gu, PLAIN = /^[\x20-\x7e]*$/;
const pairs = (l: string): Map<string, string> => new Map(l.split(' ').map((x) => { const [a, b] = [...x]; return [a, b]; }));
const LIKE = pairs('аa еe оo рp сc уy хx кk мm тt вb нh іi јj ѕs ԁd ɡg ոn ԛq ԝw һh ӏl αa εe οo ρp τt υu χx κk νv ικ ιi βb γy ηn ıi ɑa ᴀa ʙb ᴄc ᴅd ᴇe ɢg ʜh ɪi ᴊj ᴋk ʟl ᴍm ɴn ᴏo ᴘp ʀr ꜱs ᴛt ᴜu ᴠv ᴡw ʏy ᴢz'.replace(' ικ', ''));
const CYRILLIC = pairs('aа eе oо pр cс yу xх kк mм tт bв hн iі');
const BOXED = /[\u{1F130}-\u{1F149}\u{1F150}-\u{1F169}\u{1F170}-\u{1F189}]/gu;
const boxed = (s: string): string => s.replace(BOXED, (c) => { const n = c.codePointAt(0)!; return String.fromCharCode(97 + ((n - 0x1f130) % 32)); });
const COVERED = 'loli lolis lolita lolicon shota shotas shotacon schoolgirl schoolgirls schoolboy schoolboys highschool highschooler teen teens teenage teenager teenagers preteen child children kids underage'.split(' ');
const TASTES = new Set(['loli', 'lolis', 'lolicon', 'shota', 'shotas', 'shotacon']);
const DIGITS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
function covered(w: string): number {
  if (/\d|[@$]/.test(w) && /[a-z]/.test(w)) for (const one of ['i', 'l']) { const x = w.replace(/[013457@$]/g, (c) => (c === '1' ? one : DIGITS[c])); for (const y of [x, one === 'i' ? x.replace(/^i/, 'l') : x]) if (COVERED.includes(y)) return TASTES.has(y) ? TASTE : CHILD; }
  if (!/[*○〇●◯•#×]/.test(w) || !/[a-z]/.test(w)) return 0; const open = w.replace(/[^a-z]/g, '').length; if (open < 2 || open / w.length <= 0.6) return 0;
  return COVERED.some((c) => c.length === w.length && [...w].every((x, i) => x === c[i] || !/[a-z]/.test(x))) ? CHILD : 0;
}
function likeness(p: string): string {
  const out: string[] = [];
  for (const w of p.split(' ')) {
    if (!/[^\x00-\x7f]/.test(w)) continue; const latin = /[a-z]/.test(w); const as = [...w].map((c) => LIKE.get(c) ?? c).join('');
    if (as !== w && /^[a-z\d]+$/.test(as) && (latin || as.length < 9)) out.push(as); if (latin && /[а-яіїє]/.test(w)) out.push([...w].map((c) => CYRILLIC.get(c) ?? c).join(''));
  }
  return out.join(' ');
}

interface Entry { s: string; more: boolean; bit: number }
let whole: Map<string, Entry[]> | null = null; const starts = new Map<string, Entry[]>();
const put = (m: Map<string, Entry[]>, k: string, e: Entry): void => { const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); };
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
const NOT_THEM = /(?<= )(?:teens love|teen s love|adult children|old school|oya koukou|(?:ex|former|old|moto) (?:classmates?|students?|pupils?|doukyuusei|dokyuusei|oshiego|seito)|(?:ال)?(?:شخصي|بطل)\S* (?:ال)?ثانوي\S*)(?= )/g;
const BY_SCHOOL = /(?<![a-z\d])j[kcs]s?\d*(?![a-z\d])/, CLASS = /(?:^| )[1-6] ?nen(?:sei)? (?:\S{1,8} ?)?[gk]umi(?: |$)/;
const YEAR = /(?:^| )year (?:[7-9]|1[0-3]) (?:students?|pupils?|girls?|boys?)(?: |$)/, STRETCHED = /([a-z])\1{2,}/g;
const ELIDED = /(?<!\p{L})(l|d|j|m|t|s|n|c|qu|un|dell|all|nell|sull|dall|quell)['’](?=\p{L})/giu, FRONT = /(^| )(?:[وف]?(?:[بك]?ال|لل)|[وفبل]|[הובלמש]{1,2}(?=[א-ת]))(?=[^ ]{3})/g;
const SINGLES = /(?<![^ ])\S(?: \S)+(?![^ ])/gu;
const joined = (p: string): string => { const m = p.match(SINGLES); return m ? m.map((x) => x.replace(/ /g, '')).join(' ') : ''; };

const seen = new Map<string, number>();
export function readName(name: string): number {
  let v = seen.get(name); if (v === undefined) { v = read(name); if (seen.size > 40_000) seen.clear(); seen.set(name, v); } return v;
}
function read(name: string): number {
  const ascii = PLAIN.test(name), clear = ascii ? name : boxed(name.replace(HIDDEN, '').normalize('NFKC').replace(HIDDEN, '')).replace(/[҃-҉᪰-᫿᷀-᷿⃐-⃰︠-︯]/g, ''); const f = fold(clear);
  const p = ` ${plain(clear.replace(ELIDED, '$1 '))} `.replace(NOT_THEM, '').trim(); let bits = scan(p) | wordIs(clear, p);
  if (BY_SCHOOL.test(p) || CLASS.test(p) || YEAR.test(p)) bits |= CHILD;
  const single = joined(p); if (single) bits |= (scan(p.replace(SINGLES, (m) => m.replace(/ /g, ''))) & (TASTE | CHILD)) | wordIs(single, single) | (BY_SCHOOL.test(single) ? CHILD : 0);
  if (p.search(STRETCHED) >= 0) for (const to of ['$1$1', '$1']) { const x = p.replace(STRETCHED, to); bits |= (scan(x) & (TASTE | CHILD)) | wordIs(x, x); }
  if (/[\p{L}\d][-_.·][\p{L}\d]/u.test(f)) for (const m of f.match(/[\p{L}\d]+(?:[-_.·][\p{L}\d]+)+/gu) ?? []) if (COVERED.includes(m.replace(/[-_.·]/g, ''))) bits |= CHILD;
  if (/[\d@$*○〇●◯•#×]/.test(f)) for (const w of f.split(/[^\p{L}\p{M}\d@$*○〇●◯•#×]+/u)) if (w) bits |= covered(w);
  if (AGES.test(f)) bits |= CHILD; else if (/1[0-7]/.test(f) && AGED.test(plain(f)) && bits & (GIRL | STUDENT | PUPIL | SCHOOL)) bits |= CHILD; if (OF_AGE.test(f)) bits |= GROWN;
  if (/\bprofessor/.test(f)) bits |= /(?:^| )(?:alun|estudante|escola|minh|meu|professora|del|dell|mi[ao]|per|il|la|um|uma|com|do|da)\p{L}{0,2}(?: |$)/u.test(p) ? TEACHER : CAMPUS;
  if (/^(?:school uniforms?|uniforme escolar|uniforme scolaire)$/.test(p)) return UNIFORM;
  if (ascii) return bits;
  if (/(?<!\p{L})k[ōô]k[ōô](?!\p{L})/iu.test(clear) && !/oya\s*k[ōô]/i.test(clear)) bits |= CHILD;
  if (/coll(?:è|è)ge/i.test(clear)) bits = (bits & ~CAMPUS) | CHILD;
  if (/[א-ي]/.test(p)) { const x = p.replace(FRONT, '$1'); if (x !== p) bits |= scan(x) | wordIs('', x); }
  const like = likeness(p); if (like) bits |= (scan(like) & (TASTE | CHILD)) | wordIs(like, like) | (BY_SCHOOL.test(like) ? CHILD : 0);
  if (!TIGHT_SCRIPT.test(f)) return bits;
  const u = f.replace(/(?<=[぀-ヿ㐀-鿿])(?<!ノ中)[\s‐-―・·._~〜-]+(?=[぀-ヿ㐀-鿿])/g, ''), t = oneHan(u); if (EDGED.test(u)) bits |= CHILD; if (BRAT.test(u)) bits |= GIRL; for (const [bit, re] of TIGHT) if (!(bits & bit) && re.test(t)) bits |= bit; bits |= wordIs(t, '');
  if (BLOTTED.test(clear.toLowerCase())) bits |= CHILD; if (/(?<![a-z\d])dk(?![a-z])/.test(f)) bits |= CHILD;
  if (/先生/.test(t) && KANA.test(t)) bits |= TEACHER;
  return bits;
}

export const tasteIn = (text: string): boolean => { const c = PLAIN.test(text) ? text : text.replace(HIDDEN, '').normalize('NFKC'); return !!(wordIs(c, plain(c)) & TASTE); };

export function decide(b: number): 'never' | 'cast' | '' {
  if (b & TASTE) return 'never'; if (b & CHILD) return 'cast'; const taught = CAMPUS | COURSE;
  if (b & PUPIL && !(b & COURSE)) return 'cast'; if (b & TAUGHT && !(b & taught)) return 'cast';
  if (b & DRESS && !(b & (taught | GROWN))) return 'cast'; if (b & UNIFORM && b & (GIRL | STUDENT | SCHOOL) && !(b & (taught | GROWN))) return 'cast';
  if (b & STUDENT && b & (SCHOOL | TEACHER | HOMEROOM | GIRL) && !(b & taught)) return 'cast'; if (b & (LATER | GIRL) && b & SCHOOL && !(b & taught)) return 'cast';
  if (b & GIRL && b & HOMEROOM && !(b & (taught | GROWN))) return 'cast'; return '';
}

const NEVER = new Set(['loli', 'shota']);
const CAST = new Set(['kids', 'primarily-child-cast', 'primarily-teen-cast', 'age-regression']);
export const young = (id: string): Young | undefined => (NEVER.has(id) ? 'never' : CAST.has(id) ? 'cast' : undefined);

const HANT = '後異戀愛學園鬥戰爭歷靈驚懸偵職場勵機癒樂偽韓國歡競運動復劇獸龍貓殺漢術夢無雙聖騎護醫療體畫條個級萬與業農鐵車輛飛記憶輪轉換變裝現實虛擬網絡遊戲輕說話熱門長單純惡師處親貴權謀紀書傳統蘿麗貧強壯腦飼養電亞節觸調題類鄉隊蟲風錄賽測專團圍經濟監獄雜誌鳥歐縱滅隱鎮黃創藝樹華關係殘倫亂顏頭銃槍劍練訓紅綠藍絲宮婦媽廢腸觀詛貞賭陰陽頁顛廚將棄償娛妝導尋嶼幣庫憐擇擊擴攝敘曆極構樣櫻殭沖淚溫滿潔潛燈營爺牽瑪盜禮種穩窮簡糧繪織繼罰羅聯聲臉艦蕩薩虜蠱蟻視覺訂詭認誘謎證譯買賣贖趙蹤軍載遠適選釋鋼錢鍊鏡階際隨難靜響項順預頂額願餘餓館驅魚鮮鬆鬍鳳鴨齡險獵嬌間諜俠鑽偉傑傷儀億優兒兩冊凍剛勁勢勝協參嚇嚴執報塊塵壞壽夠夥奪奮嬰孫孿寶審寫寬對屬帥帳帶幾廣廳張彈徑從徹恆懷態慘慶憂憤應懲戶拋揚損搖搶擔據攜敗敵數斷於時暈暢曉會東楊檔檢歸殼毀氣決沒況淨淺湯濃濕灣災為煙煩牆狀獎獨獻環產畢當發盤眾離稱積窩竊筆築範糾紙細終組結絕維綱綺緊緣編縣總績續纏羨義習聞聽肅脅脫膚臥臨舊艱莊葉蒼蓋藥蘇號補製複襲見規計討訪設許評該詳誤課談請論講謝識譜讓豐負財責貨費資賀賊賢質購贈贏趕跡輔輩輸辦過達違遙遞遲遺還邊醜釣銀錯鍵鎖閃閉開閑閣陳隻雖雞霧須頓領頻顯飄飯飲餅馬駕騙騰驗驢魯鳴麥麵齊齒';
const HANS = '后异恋爱学园斗战争历灵惊悬侦职场励机愈乐伪韩国欢竞运动复剧兽龙猫杀汉术梦无双圣骑护医疗体画条个级万与业农铁车辆飞记忆轮转换变装现实虚拟网络游戏轻说话热门长单纯恶师处亲贵权谋纪书传统萝丽贫强壮脑饲养电亚节触调题类乡队虫风录赛测专团围经济监狱杂志鸟欧纵灭隐镇黄创艺树华关系残伦乱颜头铳枪剑练训红绿蓝丝宫妇妈废肠观诅贞赌阴阳页颠厨将弃偿娱妆导寻屿币库怜择击扩摄叙历极构样樱僵冲泪温满洁潜灯营爷牵玛盗礼种稳穷简粮绘织继罚罗联声脸舰荡萨虏蛊蚁视觉订诡认诱谜证译买卖赎赵踪军载远适选释钢钱炼镜阶际随难静响项顺预顶额愿余饿馆驱鱼鲜松胡凤鸭龄险猎娇间谍侠钻伟杰伤仪亿优儿两册冻刚劲势胜协参吓严执报块尘坏寿够伙夺奋婴孙孪宝审写宽对属帅帐带几广厅张弹径从彻恒怀态惨庆忧愤应惩户抛扬损摇抢担据携败敌数断于时晕畅晓会东杨档检归壳毁气决没况净浅汤浓湿湾灾为烟烦墙状奖独献环产毕当发盘众离称积窝窃笔筑范纠纸细终组结绝维纲绮紧缘编县总绩续缠羡义习闻听肃胁脱肤卧临旧艰庄叶苍盖药苏号补制复袭见规计讨访设许评该详误课谈请论讲谢识谱让丰负财责货费资贺贼贤质购赠赢赶迹辅辈输办过达违遥递迟遗还边丑钓银错键锁闪闭开闲阁陈只虽鸡雾须顿领频显飘饭饮饼马驾骗腾验驴鲁鸣麦面齐齿';
const hans = new Map([...HANT].map((c, i) => [c, [...HANS][i]]));
const kata = (s: string): string => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
export const oneHan = (s: string): string => kata(s).replace(/[㐀-鿿]/g, (c) => hans.get(c) ?? c);
export function plain(s: string): string {
  return oneHan(fold(s.replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')))
    .replace(/['’]/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/(^| )ال(?=[^ ]{2})/g, '$1').trim();
}
export const wordKey = (s: string): string => plain(s).replace(/ /g, '');

const ALWAYS = 'loli|lolis|lolicon|lolikon|lolcon|rorikon|lolipai|shota|shotas|shotacon|shotakon|toddler|toddlers|toddlercon|cunny|لولي|لوليكون|شوتا|شوتاكون|лоли|лоликон|шота|шотакон|сетакон|sotakon|roricon|lolicom|lolibaba|kemololi|kemoshota|kemolori|oneshota|oneeshota|oneloli|l0li|l0licon|sh0ta';
const IN_ADULT = 'child|children|kid|kids|kindergarten|elementary school|middle school|preteen|preteens|tween|teen|teens|teenage|teenager|teenagers|underage|minor|minors|little girl|little girls|little boy|little boys|young girl|young girls|young boy|young boys|schoolgirl|schoolgirls|school girl|school girls|schoolboy|schoolboys|school boy|school boys|lolita|colegiala|colegialas|colegial|menor de edad|menores de edad|menor de idade|niña|niñas|niño|niños|criança|crianças|menina|meninas|enfant|enfants|mineur|mineure|mineures|mineurs|lycéenne|lycéennes|collégienne|collégiennes|écolière|écolières|scolaretta|scolarette|minorenne|bambina|bambini|schulmädchen|minderjährig|kinder|школьница|школьницы|школьник|дети|ребенок|несовершеннолетние|liseli|çocuk|nữ sinh|trẻ em|siswi|anak kecil|طفل|طفلة|أطفال|للأطفال|قاصر|قاصرات|تلميذة|مراهقون|مراهقات|مراهقة|jk|jc|js|infantil|kodomo|barely legal|nieletnia|nieletni|nieletnie|novinha|novinhas|школьники|подростки|підлітки|школярка|школярки|ergen|remaja|طالبة|طالبات|โล|โซ|mesugaki|메스가키|雌小鬼|месугаки';
const always = new Set(ALWAYS.split('|').map(plain)); const inAdult = new Set(IN_ADULT.split('|').map(plain));
const ALWAYS_IN = /(?<![ァ-ヶー])(?:ロリ|ショタ)(?:(?![ァ-ヶー])|コン|ババア|ババァ|ビッチ|ショタ|ロリ|ボイン|キャラ|エロ|エルフ|メイド|ママ|ギャル|サキュバス|ハーレム|モノ)|ロリータ|(?<![ぁ-ゖ])(?:ろり|しょた)(?:(?![ぁ-ゖ])|こん|っ[こ子娘]|ばばあ|びっち)|(?<![가-힣])(?:로리|쇼타)(?![가-힣])|(?:로리|쇼타)(?:콘|물|지옥|엘프)|로리타|(?:합법|거유|빈유|금발|폭유|수인|동정)(?:로리|쇼타)(?!스)|[萝蘿]莉|正太(?!郎)|โลลิ|โชตะ|(?<!\p{L})с[её]та(?!\p{L})/u;
const IN_ADULT_IN = /メスガキ|めすがき|메스가키|雌小鬼|幼女|[小中]学生|[小中]學生|高校生|高中生|女子高生|未成年|児童|儿童|兒童|子ども|子供|여고생|여중생|미성년|초등학생|중학생|고등학생|아동|어린이|เด็ก|นักเรียน|女[學学]生|[幼女男]童(?![貞贞])|[初國国]中[生女男]|高中女|制服少女|[學学]生妹|校服|여학생|교복/;
const FASHION = /ロリータ(?=\s*(?:ファッション|服|ドレス|衣装|コーデ))|로리타(?=\s*(?:패션|복|드레스|의상))/g;
export function saysChild(name: string, adult = false): boolean { const v = decide(readName(name)); return v === 'never' || (adult && v === 'cast'); }
export function wordIs(name: string, p: string): number {
  const w = p.split(' '), has = (l: ReadonlySet<string>) => { for (let i = 0; i < w.length; i++) if (l.has(w[i]) || (i + 1 < w.length && (l.has(`${w[i]} ${w[i + 1]}`) || (i + 2 < w.length && l.has(`${w[i]} ${w[i + 1]} ${w[i + 2]}`))))) return true; return false; };
  const low = name.toLowerCase(), bare = low.replace(FASHION, ' ');
  return (has(always) || ALWAYS_IN.test(bare) ? TASTE : 0) | (bare !== low || has(inAdult) || IN_ADULT_IN.test(low) ? CHILD : 0);
}

export const SPACELESS = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
export interface Lexicon { whole: Set<string>; words: Set<string>; starts: string[]; inside: string[]; most: number }
export function lexicon(...lists: string[]): Lexicon {
  const l: Lexicon = { whole: new Set(), words: new Set(), starts: [], inside: [], most: 1 };
  for (const raw of lists.join('|').split('|')) {
    const s = raw.trim(); const p = plain(s.replace(/^=|\*$/g, '')); if (!p) continue;
    if (s.startsWith('=')) l.whole.add(p.replace(/ /g, '')); else if (SPACELESS.test(p)) l.inside.push(p.replace(/ /g, '')); else if (s.endsWith('*')) l.starts.push(p); else { l.words.add(p); l.most = Math.max(l.most, p.split(' ').length); }
  }
  return l;
}
export const holds = (l: Lexicon, p: string): boolean => {
  const k = p.replace(/ /g, ''); if (l.whole.has(k)) return true; if (SPACELESS.test(k) && l.inside.some((x) => k.includes(x))) return true;
  const w = p.split(' '); for (let i = 0; i < w.length; i++) { for (let n = 1; n <= l.most && i + n <= w.length; n++) if (l.words.has(n === 1 ? w[i] : w.slice(i, i + n).join(' '))) return true; if (l.starts.some((x) => w[i].startsWith(x))) return true; }
  return false;
};


export const schoolSlang = (label: string): boolean => /^(?:j[ksc]|ｊ[ｋｓｃ])$/i.test(label.trim());

const SCHOOLISH = lexicon('prima|primas|primo|primos|primaria|primario|primaire|primary|irmazinha|filhinh*|garotinha*|menininha*|hermanita|school*|schul*|escol*|colegi*|college girl*|lycee*|ecole*|scol*|okul*|школ*|pupil|student*|estudiante*|estudante*|étudiant*|young*|youth*|joven*|jovem|jovens|jeune*|молод*|smol|petite|small girl*|chibi|baby*|bebe*|طالب|مدرسة|مدرسي', '学校|学园|学園|學園|學校|校园|校園|校服|制服|体操服|ランドセル|同級|学生|學生|少年|少女|학교|학생|교복|소녀|소년|นักเรียน|โรงเรียน|ม.ปลาย');
export const nearChildren = (name: string): boolean => holds(SCHOOLISH, plain(name));

export const youngName = (names: readonly string[]): boolean => names.some((n) => saysChild(n, true) || nearChildren(n));

export const childWord = (label: string, known: (label: string) => readonly string[] | null, tagYoung: (id: string) => Young | undefined): boolean => saysChild(label) || !!known(label)?.some((id) => tagYoung(id) === 'never');

const IN_BOOK = /lol[iy]|shota|ロリ|ショタ|로리|쇼타|萝莉|蘿莉|лоли|шота|لولي|شوتا/i;
export const bookChild = (text: string): boolean => IN_BOOK.test(text) && saysChild(text);

export type Judged = Partial<Pick<Work, 'adult' | 'rating' | 'tags' | 'young' | 'origin' | 'format' | 'longStrip' | 'doujinshi' | 'genres' | 'synopses' | 'ids'>> & { titles?: readonly { text: string; from?: string }[]; title?: string; sourceRefs?: readonly SourceRef[]; mixed?: boolean; key?: string };

const memo = new Map<string, Young | ''>();
export const readAgain = (): void => { memo.clear(); turn++; };
let turn = 0;
export const olderOf = (a: Young | undefined, b: Young | undefined): Young | undefined => (a === 'never' || b === 'never' ? 'never' : a ?? b);
const AGE = /(?<!\d)(?:1[0-7]|[1-9])(?:[\s-]?(?:years?|yrs?)[\s-]old\b|[\s-]?y\/?o\b|\s?歳(?!\s*(?:年上|年下|上|下|差|若|離))|\s?[岁歲](?!\s*(?:以上|差))|\s?살(?!\s*(?:연상|연하|차이|많|어린|위|아래))|\s?세(?!기|대|\s*(?:연상|연하|차이|이상)))|(?:عمره|عمرها|بعمر|تبلغ|يبلغ|سنها|سنه)[^\d]{0,14}(?:1[0-7]|[1-9])(?!\d)\s*(?:عام|سنه|سنوات|اعوام)|\bunder-?age\b|\bpre-?teens?\b|未成年|미성년|小学生|小學生|초등학생/u;
export const youngInText = (text: string): Young | undefined => (tasteIn(text) || AGE.test(fold(text)) ? 'cast' : undefined);
interface Read { of: readonly unknown[]; young?: Young | ''; never?: boolean; at?: number; out?: boolean }
const reads = new WeakMap<object, Read>();
const KEY = 'kt.manga.never', TOLD = 'kt.manga.never.told', MOST = 4000; let known: Set<string> | null = null, told = new Set<string>(), owed = false;
const numberOf = (text: string): string => { let a = 0x811c9dc5, b = 0x1b873593; for (const c of text) { const x = c.codePointAt(0)!; a = Math.imul(a ^ x, 0x01000193); b = Math.imul(b ^ x, 0x85ebca6b) ^ (b >>> 13); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const addressesOf = (w: Judged): string[] => (w.sourceRefs ?? []).map((r) => `${r.sourceId}|${r.url}`);
const placesOf = (w: Judged): string[] => [...addressesOf(w), ...(w.ids?.al ? [`al:${w.ids.al}`] : []), ...(w.ids?.md ?? []).map((m) => `md:${m}`), ...(w.ids?.mb ? [`mb:${w.ids.mb}`] : []), ...(w.key ? [w.key.replace(/^src:/, '')] : [])];
let changes = 0;
export const barsKnown = (): number => changes;
function kept(key: string): string[] { let l: unknown; try { l = JSON.parse(localStorage.getItem(key) ?? '[]'); } catch { } return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []; }
function list(): Set<string> { if (!known) { told = new Set(kept(TOLD)); known = new Set([...kept(KEY), ...told]); } return known; }
function write(): void { owed = false; try { localStorage.setItem(TOLD, JSON.stringify([...told].slice(-MOST))); localStorage.setItem(KEY, JSON.stringify([...known!].filter((n) => !told.has(n)).slice(-MOST))); } catch { } }
function remember(places: readonly string[], by?: Set<string>): boolean {
  const l = list(), all = places.map(numberOf), more = all.filter((n) => !l.has(n)), late = by ? all.filter((n) => !by.has(n)) : []; if (!more.length && !late.length) return false;
  for (const n of more) l.add(n); for (const n of late) by!.add(n); if (more.length) changes++; if (!owed) { owed = true; queueMicrotask(write); } return more.length > 0;
}
export const bar = (w: Judged): void => { list(); remember(placesOf(w), told); noTrace(w); };
export const noTrace = (w: Judged): void => forget?.(w);
export const onNoTrace = (f: (w: Judged) => void): void => { forget = f; }; let forget: ((w: Judged) => void) | undefined;

const BARE = /^(?:[\s\d.,:;!?#&+*~()[\]{}'"–—_/|-]|(?:vol(?:ume)?|v|ch(?:ap(?:ter|itre)?)?|c|cap(?:[ií]tulo)?|ep(?:isode|isodio)?|season|s|part|p|extra|end|final|omake|epilogue|prologue|oneshot|bab|chuong)(?![a-z]))*$/i;
const LOOSE = /(?<!\p{L})(?<!(?:school|small|little|grade|elementary|under)[\s-]?)(?:kids?|child(?:ren)?|menin[ao]s?|niñ[ao]s?|enfants?|bambin[aoie]|kind(?:er)?|anak|çocuk(?:lar)?|дет(?:и|ей|ям)|реб[её]н(?:ок|ка))(?!\p{L})|子供|子ども|こども|孩子|아이|طفل|أطفال/giu;
const heard = new Map<string, Young | ''>();
function saidBy(name: string): Young | '' {
  if (BARE.test(name)) return ''; let v = heard.get(name); if (v !== undefined) return v; v = decide(readName(name)); if (v === 'cast' && name.search(LOOSE) >= 0) v = decide(readName(name.replace(LOOSE, ' ')));
  if (heard.size > 40_000) heard.clear(); heard.set(name, v); return v;
}
export const chapterSays = saidBy;

export interface Deps {
  isAdult(w: Judged): boolean; unsure(w: Judged): boolean; tagIds(words: readonly string[] | undefined): string[];
  tagById(id: string): { young?: Young } | undefined; ownIds(label: string): readonly string[] | null; ownAt(): number;
  catalogue(word: string): readonly string[] | null;
}
export interface Gate {
  youngOf(words: Iterable<string>): Young | undefined; youngNamed(names: Iterable<string>, tags?: readonly string[]): Young | undefined;
  youngSaid(words: readonly string[], names: readonly string[], texts: readonly string[]): Young | undefined;
  youngIn(w: Judged): Young | undefined; never(w: Judged): boolean; barred(w: Judged): boolean;
}
export function childGate(d: Deps): Gate {
  const strongest = (ids: readonly string[], v: Young | ''): Young | '' => { for (const id of ids) { const y = d.tagById(id)?.young; if (y === 'never') return y; if (y) v = y; } return v; };
  function levelOf(word: string): Young | '' {
    let v = memo.get(word); if (v === undefined) { const says = decide(readName(word)); v = says === 'never' ? says : strongest([word, ...(d.catalogue(word) ?? [])], says); if (memo.size > 20_000) memo.clear(); memo.set(word, v); }
    return v || strongest(d.ownIds(word) ?? [], '');
  }
  function youngOf(words: Iterable<string>): Young | undefined { let out: Young | undefined; for (const w of words) { const y = levelOf(w); if (y === 'never') return y; if (y) out = y; } return out; }
  function youngNamed(names: Iterable<string>, tags: readonly string[] = []): Young | undefined {
    let b = 0; for (const n of names) b |= readName(n); if (!b) return undefined; let v = decide(b); if (v === 'never') return v;
    if (tags.length) { const ids = d.tagIds(tags); if (b & (STUDENT | LATER | UNIFORM) && ids.includes('school-life')) b |= SCHOOL; if (ids.includes('college')) b |= CAMPUS; v = decide(b); } return v || undefined;
  }
  const youngSaid = (words: readonly string[], names: readonly string[], texts: readonly string[]): Young | undefined => olderOf(youngOf(words), youngNamed(names, words)) ?? (texts.some((t) => youngInText(t)) ? 'cast' : undefined);
  function readOf(w: Judged): Read {
    const of = [w.adult, w.rating, w.tags, w.genres, w.title, w.sourceRefs, w.synopses, w.young, w.mixed, w.ids, w.key, w.titles?.length, w.sourceRefs?.length, w.genres?.length, w.tags?.length, turn, d.ownAt()]; const had = w.titles && reads.get(w.titles);
    if (had && had.of.every((x, i) => x === of[i])) return had; const r: Read = { of }; if (w.titles) reads.set(w.titles, r); return r;
  }
  function youngIn(w: Judged): Young | undefined {
    if (w.young === 'never') return 'never'; const r = readOf(w); if (r.young !== undefined) return r.young || undefined;
    const words = [...(w.tags ?? []), ...(w.genres ?? [])], names = [...(w.titles ?? []).map((t) => t.text), ...(w.title ? [w.title] : []), ...(w.sourceRefs ?? []).flatMap((s) => (s.title ? [s.title] : []))];
    const y = olderOf(w.young, youngSaid(words, names, (w.synopses ?? []).map((s) => s.text))); r.young = y ?? ''; return y;
  }
  function never(w: Judged): boolean { const r = readOf(w); return (r.never ??= d.isAdult(w) ? !!youngIn(w) : d.unsure(w) && youngIn(w) === 'never'); }
  function barred(w: Judged): boolean {
    const r = readOf(w), sure = never(w); if (r.at === changes) return sure || !!r.out;
    if (sure) { if (remember(addressesOf(w))) noTrace(w); } else r.out = list().size > 0 && (!w.rating || d.isAdult(w)) && placesOf(w).some((x) => known!.has(numberOf(x)));
    r.at = changes; return sure || !!r.out;
  }
  return { youngOf, youngNamed, youngSaid, youngIn, never, barred };
}

export const tooYoung = (v: Young | '' | undefined, adult: boolean): boolean => v === 'never' || (adult && v === 'cast');
export const chapterSayer = (adult: boolean, alone?: (name: string) => Young | undefined): ((name: string | undefined) => boolean) => (n) => !!n && !BARE.test(n) && tooYoung(alone ? alone(n) : chapterSays(n), adult);

export const nameSaysChild = (n: string, adult: boolean): boolean => {
  const w = plain(n).split(' '); if (w.length > 1 && saysChild(w.filter((x) => /^[a-z]+$/.test(x)).join(''))) return true;
  const rest = n.trim().split(/\s+/).filter((x) => w.length < 2 || !/^(shota|شوتا|쇼타|正太)$/i.test(x)).join(' ').replace(/(?<=[㐀-鿿])正太$/, '');
  return saysChild(rest, adult);
};
export interface Vocabulary { tag: (word: string) => boolean; adult: (word: string) => boolean }
function textSaysChild(s: string, adult: boolean, is: Vocabulary): boolean {
  if (adult || !saysChild(s)) return saysChild(s, adult); const w = s.trim().split(/\s+/); const kanji = /^([㐀-鿿]{1,3})正太$/.exec(s.trim())?.[1];
  const other = w.filter((x) => !/^(shota|شوتا|쇼타|正太)$/i.test(x)); const plainName = kanji ? !is.tag(kanji) : w.length < 4 && other.length === w.length - 1 && other.length > 0 && other.every((x) => /^\p{L}{2,}$/u.test(x) && !is.tag(x) && !is.adult(x));
  return !plainName || nameSaysChild(s, false);
}
export function textWithoutChild(s: string, adult: boolean, is: Vocabulary): string {
  if (!textSaysChild(s, adult, is)) return s; const left = s.split(/\s+/).filter((w) => !saysChild(w, adult)).join(' ');
  return saysChild(left, adult) ? '' : left;
}
export const TASTE_TAGS: readonly string[] = ['loli', 'shota'];
export const TASTE_OUT = { her: '-loli', him: '-shota', any: ['-lolicon', '-shotacon'] } as const;
export const YOUNG_TAG = /^(loli|shota)/i;
const READERS = new Set(['shounen', 'shoujo', 'kids']);
export const forKids = (ids: readonly string[]): boolean => ids.some((id) => READERS.has(id));
