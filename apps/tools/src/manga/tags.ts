// The one catalogue of tags the Manga section filters by. An id is what a link and a saved search carry: never change one.
//   · MangaDex's 77 with their uuids; the extra genres of another catalogue (Ecchi, Mature, Smut, Adult, Hentai);
//   · the tags only other extensions have (groups story, world, mood);
//   · AniList's genres and tags: on the tag that means the same, the rest as «more», by AniList's own categories.
// Their names are in tagNames.ts, the words other sources use for them in tagAlias.ts (loaded when first needed), the
// finder over both in tagFind.ts.
import { fold } from '../util/arNorm';
import { CHILD, TASTE, decide, readName } from './childWords';
import { TAG_NAMES } from './tagNames';

export type TagGroup = 'genre' | 'theme' | 'format' | 'content' | 'audience' | 'story' | 'world' | 'mood' | 'more';
export interface Tag {
  id: string; group: TagGroup;
  /** «more» only: AniList's category (anime/tagFilter.ts catName gives its name). */
  cat?: string;
  /** MangaDex's uuid. */
  md?: string;
  /** AniList's genre, and its tag of the same meaning. */
  genre?: string; al?: string;
  /** Listed only while the 18+ switch is on. */
  adult?: boolean;
  /** What the tag alone says of a work that carries it (policy.ts); a work marked «Mature» is not yet one for adults. */
  rating?: 'suggestive' | 'erotica' | 'explicit';
  /** 'never': characters who are children, as a taste: such a tag can only be left out. 'cast': an ordinary tag, but on a
   *  work for adults it means the same as 'never'. */
  young?: 'never' | 'cast';
  /** Tells something of the plot. */
  spoiler?: boolean;
}
/** Whether the app may name it: with the 18+ switch off nothing that is of works for adults or sounds like it, and nothing
 *  that names children (with it on, such a tag is there to be left out). What was left out stays left out, unsaid. */
export const mayName = (x: Tag, adult: boolean): boolean => adult || !(x.adult || x.young === 'never' || x.id === 'adult-cast');

// id | MangaDex uuid | AniList genre | AniList tag
const BASE: Record<Exclude<TagGroup, 'more'>, string> = {
  genre: `
action|391b0423-d847-456f-aff0-8b0cfc03066b|Action
adventure|87cc87cd-a395-47af-b27a-93258283bbc6|Adventure
boys-love|5920b825-4181-4a17-beeb-9918b0ff7a30||Boys' Love
comedy|4d32cc48-9f00-4cca-9b5a-a839f0764984|Comedy
crime|5ca48985-9a9d-4bd8-be29-80dc0303db72||Crime
drama|b9af3a63-f058-46de-a9a0-e0c13906197a|Drama
fantasy|cdc58593-87dd-415e-bbc0-2ec27bf404cc|Fantasy
girls-love|a3c67850-4684-404e-9b7f-c69850ee5da6||Yuri
historical|33771934-028e-4cb3-8744-691e866a923e||Historical
horror|cdad7e68-1419-41dd-bdce-27753074a640|Horror
isekai|ace04997-f6bd-436e-b261-779182193d3d||Isekai
magical-girls|81c836c9-914a-4eca-981a-560dad663e73|Mahou Shoujo
mecha|50880a9d-5440-4732-9afb-8f457127e836|Mecha
medical|c8cbe35b-1b2b-4a3f-9c37-db84c4514856||Medicine
mystery|ee968100-4191-4968-93d3-f82d72be7e46|Mystery
philosophical|b1e97889-25b4-4258-b28b-cd7f4d28ea9b||Philosophy
psychological|3b60b75c-a2d7-4860-ab56-05f391bb889c|Psychological
romance|423e2eae-a7a2-4a8b-ac03-a8351462d71d|Romance
sci-fi|256c8bd9-4904-4360-bf4f-508a76d67183|Sci-Fi
slice-of-life|e5301a23-ebd9-49dd-a0cb-2add944c7fe9|Slice of Life
sports|69964a64-2f90-4d33-beeb-f3ed2875eb4c|Sports
superhero|7064a261-a137-4d3a-8848-2d385de3a99c||Superhero
thriller|07251805-a27e-4d59-b488-f0bfbec15168|Thriller
tragedy|f8f62932-27da-4fe4-8ee1-6779a8c5edba||Tragedy
wuxia|acc803a4-c95a-4c22-86fc-eb6b582d82a2||Wuxia
ecchi||Ecchi
mature
smut
adult
hentai||Hentai`,
  theme: `
aliens|e64f6742-c834-471d-8d72-dd51fc02b835||Aliens
animals|3de8c75d-8ee3-48ff-98ee-e20a65c86451||Animals
cooking|ea2bc92d-1c26-4930-9b7c-d5c0dc1b6869||Food
crossdressing|9ab53f92-3eed-4e9b-903a-917c86035ee3||Crossdressing
delinquents|da2d50ca-3018-4cc0-ac7a-6b7d472a29ea||Delinquents
demons|39730448-9a5f-48a2-85b0-a70db87b1233||Demons
genderswap|2bd2e8d0-f146-434a-9b51-fc9ff2c5fe6a||Gender Bending
ghosts|3bb26d85-09d5-4d2e-880c-c34b974339e9||Ghost
gyaru|fad12b5e-68ba-460e-b933-9ae8318f5b65||Gyaru
harem|aafb99c1-7f60-43fa-b75f-fc9502ce29c7||Female Harem
incest|5bd0e105-4481-44ca-b6e7-7544da56b1a3||Incest
loli|2d1f5d56-a1e5-4d0d-a961-2193588b08ec
mafia|85daba54-a71c-4554-8a28-9901a8b0afad||Mafia
magic|a1f53773-c69a-4ce5-8cab-fffcd90b1565||Magic
mahjong|cb562697-929f-4d28-9d66-6d3995bf2592||Mahjong
martial-arts|799c202e-7daa-44eb-9cf7-8a3c0441531e||Martial Arts
military|ac72833b-c4e9-4878-b9db-6c8a4a99444a||Military
monster-girls|dd1f77c5-dea9-4e2b-97ae-224af09caf99||Monster Girl
monsters|36fd93ea-e8b8-445e-b836-358f02b3d33d
music|f42fbf9e-188a-447b-9fdc-f19dc1e4d685|Music
ninja|489dd859-9b61-4c37-af75-5b18e88daafc||Ninja
office-workers|92d6d951-ca5e-429c-ac78-451071cbf064||Office
police|df33b754-73a3-4c54-80e6-1a74a8058539||Police
post-apocalyptic|9467335a-1b83-4497-9231-765337a00b96||Post-Apocalyptic
reincarnation|0bc90acb-ccc1-44ca-a34a-b9f3a73259d0||Reincarnation
reverse-harem|65761a2a-415e-47f3-bef2-a9dababba7a6||Male Harem
samurai|81183756-1453-4c81-aa9e-f6e1b63be016||Samurai
school-life|caaa44eb-cd40-4177-b930-79d3ef2afe87||School
shota|ddefd648-5140-4e5f-ba18-4eca4071d19b
supernatural|eabc5b4c-6aff-42f3-b657-3e90cbd00b75|Supernatural
survival|5fff9cde-849c-4d78-aab0-0d52b2ee1d25||Survival
time-travel|292e862b-2d17-4062-90a2-0356caa4ae27||Time Manipulation
traditional-games|31932a7e-5b8e-49a6-9f12-2afa39dc544c
vampires|d7d1730f-6eb0-4ba6-9437-602cac38664c||Vampire
video-games|9438db5a-7e2a-4ac0-b39e-e0d95a34b8a8||Video Games
villainess|d14322ac-4d6f-4e9b-afd9-629d5f4d8a41||Villainess
virtual-reality|8c86611e-fab7-4986-9dec-d1a2f44acdd5||Virtual World
zombies|631ef465-9aba-4afb-b0fc-ea10efe274a8||Zombie`,
  format: `
4-koma|b11fda93-8f1d-4bef-b2ed-8803d3733170||4-koma
adaptation|f4122d1c-3b44-44d0-9936-ff7502c39ad3
anthology|51d83883-4103-437c-b4b1-731cb73d786c||Anthology
award-winning|0a39b5a1-b235-4886-a747-1d05d216532d
doujinshi|b13b2a48-c720-44a9-9c77-39c9979373fb
fan-colored|7b2ce280-79ef-4c09-9b58-12b7c23a9b78
full-color|f5ba408b-0e7a-484d-8d49-4e9125ac96de||Full Color
long-strip|3e2b8dae-350e-4ab8-a8ce-016e844b9f0d||Long Strip
official-colored|320831a8-4026-470b-94f6-8353740e6f04
oneshot|0234a31e-a729-4e28-9d6a-3f87c4966b9e
self-published|891cf039-b895-47f0-9229-bef4c96eccd4
web-comic|e197df38-d0e7-43b5-9b09-2842d0c326dd
novel
artbook`,
  content: `
gore|b29d6a3d-1569-4e7a-8caf-7557bc92cd5d||Gore
sexual-violence|97893a4c-12af-4dac-b6be-0dffb353568e||Rape`,
  audience: `
shounen|||Shounen
shoujo|||Shoujo
seinen|||Seinen
josei|||Josei
kids|||Kids`,
  story: `
murim
cultivation|||Cultivation
xianxia
xuanhuan
system
regression
returner
transmigration
revenge|||Revenge
super-power|||Super Power
overpowered
dungeons|||Dungeon
tower
necromancer|||Necromancy
genius
villain
death-game|||Death Game
strategy-game
amnesia|||Amnesia
conspiracy|||Conspiracy
curses|||Curses
bodyswap|||Body Swapping
love-triangle|||Love Triangle
childhood-friends
cohabitation|||Cohabitation
age-gap|||Age Gap
coming-of-age|||Coming of Age
fighting
organized-crime|||Criminal Organization
hidden-identity
rise-from-nothing
world-conquest
quests
tournament
friends-to-lovers
enemies-to-lovers
obsessive-love
social-issues`,
  world: `
dark-fantasy
urban-fantasy|||Urban Fantasy
steampunk|||Steampunk
cyberpunk|||Cyberpunk
dystopian|||Dystopian
space|||Space
western|||Cowboys
medieval|||Medieval
modern
war|||War
political|||Politics
royalty|||Royal Affairs
showbiz
workplace|||Work
college|||College
academy
mythology|||Mythology
folklore
noir|||Noir
spy|||Espionage
detective|||Detective
robots|||Robots
dragon|||Dragons
pirates|||Pirates
demon-lord
heroes
knights
guilds
empires
hunters
mercenaries
mages
undead
magical-creatures
artifacts
future`,
  mood: `
suspense
parody|||Parody
iyashikei|||Iyashikei
wholesome
gag-humor
dementia
avant-garde
family|||Family Life
childcare|||Parenthood
pets
idols|||Idol
performing-arts
visual-arts|||Drawing
racing
cars|||Cars
team-sports
combat-sports
esports|||E-Sports
elf|||Elf
beasts
maid|||Maids
tsundere|||Tsundere
yandere|||Yandere
tomboy|||Tomboy
adult-cast|||Primarily Adult Cast
cgdct|||Cute Girls Doing Cute Things
omegaverse|||Omegaverse
guideverse
lgbtq|||LGBTQ+ Themes
biography|||Biographical
memoir|||Autobiographical
educational|||Educational
literature|||Classic Literature
bullying|||Bullying
inspirational
dark
dark-romance
doting-love
ceo
bishoujo
bishounen
otome-game
cats
muscles`,
};
// AniList's other tags by category (its name for each is the English one of tagNames.ts). * = 18+, ~ = tells the plot,
// + = not AniList's: words at least three extensions filter by that nobody else has.
const MORE: Record<string, string> = {
  'Cast-Main Cast': 'anti-hero elderly-protagonist ensemble-cast estranged-family female-protagonist male-protagonist primarily-animal-cast primarily-child-cast primarily-female-cast primarily-male-cast primarily-teen-cast',
  'Cast-Traits': 'age-regression agender angels anthropomorphism aromantic arranged-marriage artificial-intelligence asexual bisexual butler centaur chimera chuunibyou clone cosplay cyborg dinosaurs disability dissociative-identities dullahan fairy femboy +furry +glasses goblin gods hikikomori homeless kemonomimi kuudere mermaid monster-boy nekomimi +non-human nudity nun +nurse office-lady oiran ojou-sama orphan shrine-maiden skeleton succubus tanned-skin teacher transgender twins veterinarian vikings vtuber werewolf witch +nerd',
  'Setting-Scene': 'bar boarding-school camping circus coastal desert foreign inn konbini middle-east natural-disaster outdoor-activities prison restaurant rural school-club snowscape urban wilderness',
  'Setting-Time': 'achronological-order anachronism ancient-china time-skip~',
  'Setting-Universe': 'afterlife~ alternate-universe~ augmented-reality',
  'Sexual Content': 'ahegao* amputation* anal-sex* armpits* ashikoki* asphyxiation* bondage* boobjob* +bukkake* cervix-penetration* cumflation* cunnilingus* deepthroat* defloration* dilf* double-penetration* erotic-piercings* exhibitionism* facial* feet* fellatio* femdom* +filming* fingering* fisting* flat-chest* futanari* group-sex* hair-pulling* handjob* human-pet* +humiliation* hypersexuality* +interracial* irrumatio* lactation* large-breasts* +lingerie* male-pregnancy* masochism* masturbation* mating-press* milf* +mind-break* nakadashi* netorare* netorase* netori* oyakodon* pet-play* prostitution* public-sex* rimjob* sadism* scat* scissoring* sex-toys* shimaidon* sixty-nine* squirting* +stockings* strap-on* sumata* swapping* sweat* +swimsuit* tentacles* threesome* +uncensored* virginity* vore* voyeur* watersports* zoophilia* +big-ass* +chubby* +hairy* +spanking* +x-ray* +sole-female* +sole-male* +feminization* +inflation* +breast-expansion* +big-penis* +married-woman* +vanilla*',
  'Technical': 'achromatic advertisement +ai-generated cgi episodic flash full-cgi gekiga graduation-project mixed-media no-dialogue non-fiction pov puppetry rotoscoping short-form-chapter stop-motion vertical-video',
  'Theme-Action': 'archery battle-royale fugitive guns spearplay swordplay +violence',
  'Theme-Arts': 'acting ballet calligraphy crafts fashion kabuki makeup manzai modeling photography rakugo writing',
  'Theme-Arts-Music': 'band classical-music dancing hip-hop-music jazz-music metal-music musical-theater rock-music',
  'Theme-Comedy': 'satire slapstick surreal-comedy',
  'Theme-Drama': 'class-struggle eco-horror fake-relationship +friendship kingdom-management rehabilitation suicide',
  'Theme-Fantasy': 'alchemy exorcism fairy-tale henshin kaiju reverse-isekai shapeshifting youkai',
  'Theme-Game': 'board-game',
  'Theme-Game-Card & Board Game': 'card-battle go karuta poker shogi',
  'Theme-Game-Sport': 'acrobatics airsoft american-football athletics badminton baseball basketball bowling boxing cheerleading cycling fencing fishing fitness football golf handball ice-sports judo lacrosse parkour rugby scuba-diving skateboarding sumo surfing swimming table-tennis tennis volleyball wrestling',
  'Theme-Other': 'adoption astronomy blackmail body-horror body-image brainwashing cannibalism chibi cosmic-horror creature-taming crossover denpa drugs economics environmental ero-guro exiled filmmaking found-family gambling human-experimentation indigenous-cultures language-barrier lost-civilization marriage matriarchy memory-manipulation meta mountaineering otaku-culture pandemic pregnancy prophecy proxy-battle psychosexual religion rescue slavery software-development terrorism torture travel vocal-synth',
  'Theme-Other-Organisations': 'assassins cult firefighters gangs triads yakuza',
  'Theme-Other-Vehicle': 'aviation mopeds motorcycles ships tanks trains',
  'Theme-Romance': 'cheating heterosexual inseki interspecies matchmaking mixed-gender-harem polyamorous +romantic-subtext teens-love* unrequited-love',
  'Theme-Sci-Fi': 'space-opera time-loop tokusatsu',
  'Theme-Sci-Fi-Mecha': 'real-robot super-robot',
  'Theme-Slice of Life': 'agriculture cute-boys-doing-cute-things horticulture poverty',
};

const set = (s: string) => new Set(s.split(' '));
const ADULT = set('mature smut adult hentai omegaverse');
const NEVER = set('loli shota');
const CAST = set('kids primarily-child-cast primarily-teen-cast age-regression');
const RATING: Record<string, Tag['rating']> = { ecchi: 'suggestive', mature: 'suggestive', smut: 'erotica', 'teens-love': 'erotica', adult: 'explicit', hentai: 'explicit' };
/** 18+ words that say little of the work itself. */
const MILD = set('armpits feet flat-chest large-breasts lingerie stockings sweat swimsuit virginity');

const LANGS = ['en', 'ar', 'ja', 'ko', 'zh'];
/** id → its names, in the order of LANGS; the kinds that are not tags too ('type:manhwa'). */
export const NAMES: ReadonlyMap<string, readonly string[]> = new Map(TAG_NAMES.trim().split('\n').map((l) => { const [id, ...n] = l.split('|'); return [id, n] as const; }));
/** A tag's name (or a kind's, 'type:manhwa') in one of the app's languages. («type:webtoon», from an old link, is the long
 *  strip.) */
export function tagName(id: string, lang: string): string { const n = NAMES.get(id === 'type:webtoon' ? 'long-strip' : id); return n?.[Math.max(0, LANGS.indexOf(lang.slice(0, 2)))] ?? own?.name(id) ?? id; }
/** What only the reader's own extensions have a word for: tagLearn.ts puts itself here once it is loaded. Such a tag's id
 *  is «~» and its key; it is in no list of this file, and gone when the last extension that knew it is. */
export interface OwnTags {
  tag(id: string): Tag | undefined; name(id: string): string | undefined; ids(label: string): readonly string[] | null; /** Another number once any of that may have changed. */ at?: () => number;
  /** For the finder; `near`: near misses, when nothing holds what was typed. */ find(text: string, o: { adult: boolean; near: boolean }): { id: string; name: string; by?: string }[];
}
let own: OwnTags | null = null;
let turn = 0;
export const setOwnTags = (o: OwnTags | null): void => { own = o; turn += 1e9; };
export const ownAt = (): number => turn + (own?.at?.() ?? 0);
export const ownIds = (label: string): readonly string[] | null => own?.ids(label) ?? null;
export const ownFind = (text: string, o: { adult: boolean; near: boolean }): { id: string; name: string; by?: string }[] => own?.find(text, o) ?? [];

const young = (id: string): Tag['young'] => (NEVER.has(id) ? 'never' : CAST.has(id) ? 'cast' : undefined);
export const TAGS: readonly Tag[] = [
  ...Object.entries(BASE).flatMap(([group, rows]) => rows.trim().split('\n').map((l): Tag => {
    const [id, md, genre, al] = l.split('|');
    return { id, group: group as TagGroup, md: md || undefined, genre: genre || undefined, al: al || undefined, adult: ADULT.has(id), rating: RATING[id], young: young(id) };
  })),
  ...Object.entries(MORE).flatMap(([cat, ids]) => ids.split(' ').map((s): Tag => {
    const id = s.replace(/[+*~]/g, ''); const adult = s.includes('*');
    return { id, group: 'more', cat, al: s.startsWith('+') ? undefined : tagName(id, 'en'), adult, rating: RATING[id] ?? (adult ? (MILD.has(id) ? 'suggestive' : 'explicit') : undefined), young: young(id), spoiler: s.includes('~') };
  })),
];
const BY_ID: ReadonlyMap<string, Tag> = new Map(TAGS.map((x) => [x.id, x]));
export const tagById = (id: string): Tag | undefined => BY_ID.get(id) ?? (id.startsWith('~') ? own?.tag(id) : undefined);
const BY_MD: ReadonlyMap<string, Tag> = new Map(TAGS.flatMap((x) => (x.md ? [[x.md, x] as const] : [])));
export const tagByMd = (uuid: string): Tag | undefined => BY_MD.get(uuid);

/* ---------- words ---------- */
// (Traditional characters met in tag names → the simplified ones; Japanese shares many, and is folded the same way.)
const HANT = '後異戀愛學園鬥戰爭歷靈驚懸偵職場勵機癒樂偽韓國歡競運動復劇獸龍貓殺漢術夢無雙聖騎護醫療體畫條個級萬與業農鐵車輛飛記憶輪轉換變裝現實虛擬網絡遊戲輕說話熱門長單純惡師處親貴權謀紀書傳統蘿麗貧強壯腦飼養電亞節觸調題類鄉隊蟲風錄賽測專團圍經濟監獄雜誌鳥歐縱滅隱鎮黃創藝樹華關係殘倫亂顏頭銃槍劍練訓紅綠藍絲宮婦媽廢腸觀詛貞賭陰陽頁顛廚將棄償娛妝導尋嶼幣庫憐擇擊擴攝敘曆極構樣櫻殭沖淚溫滿潔潛燈營爺牽瑪盜禮種穩窮簡糧繪織繼罰羅聯聲臉艦蕩薩虜蠱蟻視覺訂詭認誘謎證譯買賣贖趙蹤軍載遠適選釋鋼錢鍊鏡階際隨難靜響項順預頂額願餘餓館驅魚鮮鬆鬍鳳鴨齡險獵嬌間諜俠鑽偉傑傷儀億優兒兩冊凍剛勁勢勝協參嚇嚴執報塊塵壞壽夠夥奪奮嬰孫孿寶審寫寬對屬帥帳帶幾廣廳張彈徑從徹恆懷態慘慶憂憤應懲戶拋揚損搖搶擔據攜敗敵數斷於時暈暢曉會東楊檔檢歸殼毀氣決沒況淨淺湯濃濕灣災為煙煩牆狀獎獨獻環產畢當發盤眾離稱積窩竊筆築範糾紙細終組結絕維綱綺緊緣編縣總績續纏羨義習聞聽肅脅脫膚臥臨舊艱莊葉蒼蓋藥蘇號補製複襲見規計討訪設許評該詳誤課談請論講謝識譜讓豐負財責貨費資賀賊賢質購贈贏趕跡輔輩輸辦過達違遙遞遲遺還邊醜釣銀錯鍵鎖閃閉開閑閣陳隻雖雞霧須頓領頻顯飄飯飲餅馬駕騙騰驗驢魯鳴麥麵齊齒';
const HANS = '后异恋爱学园斗战争历灵惊悬侦职场励机愈乐伪韩国欢竞运动复剧兽龙猫杀汉术梦无双圣骑护医疗体画条个级万与业农铁车辆飞记忆轮转换变装现实虚拟网络游戏轻说话热门长单纯恶师处亲贵权谋纪书传统萝丽贫强壮脑饲养电亚节触调题类乡队虫风录赛测专团围经济监狱杂志鸟欧纵灭隐镇黄创艺树华关系残伦乱颜头铳枪剑练训红绿蓝丝宫妇妈废肠观诅贞赌阴阳页颠厨将弃偿娱妆导寻屿币库怜择击扩摄叙历极构样樱僵冲泪温满洁潜灯营爷牵玛盗礼种稳穷简粮绘织继罚罗联声脸舰荡萨虏蛊蚁视觉订诡认诱谜证译买卖赎赵踪军载远适选释钢钱炼镜阶际随难静响项顺预顶额愿余饿馆驱鱼鲜松胡凤鸭龄险猎娇间谍侠钻伟杰伤仪亿优儿两册冻刚劲势胜协参吓严执报块尘坏寿够伙夺奋婴孙孪宝审写宽对属帅帐带几广厅张弹径从彻恒怀态惨庆忧愤应惩户抛扬损摇抢担据携败敌数断于时晕畅晓会东杨档检归壳毁气决没况净浅汤浓湿湾灾为烟烦墙状奖独献环产毕当发盘众离称积窝窃笔筑范纠纸细终组结绝维纲绮紧缘编县总绩续缠羡义习闻听肃胁脱肤卧临旧艰庄叶苍盖药苏号补制复袭见规计讨访设许评该详误课谈请论讲谢识谱让丰负财责货费资贺贼贤质购赠赢赶迹辅辈输办过达违遥递迟遗还边丑钓银错键锁闪闭开闲阁陈只虽鸡雾须顿领频显飘饭饮饼马驾骗腾验驴鲁鸣麦面齐齿';
const hans = new Map([...HANT].map((c, i) => [c, [...HANS][i]]));
const kata = (s: string): string => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
/** Hiragana as katakana, traditional characters as simplified. */
export const oneHan = (s: string): string => kata(s).replace(/[㐀-鿿]/g, (c) => hans.get(c) ?? c);
/** A word ready to be compared: folded as the rest of the app does (arNorm), hiragana as katakana, traditional characters
 *  as simplified, whatever is not a letter or a digit as one space; the Arabic article is left aside. */
export function plain(s: string): string {
  return oneHan(fold(s.replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')))
    .replace(/['’]/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/(^| )ال(?=[^ ]{2})/g, '$1').trim();
}
/** The same with no spaces: «Slice of Life», «slice-of-life» and «sliceoflife» are one word. */
export const wordKey = (s: string): string => plain(s).replace(/ /g, '');

/* ---------- characters who are children ---------- */
// (Here and not among the aliases: this one is never waited for. childWords.ts reads a whole name with these and with all
// the plainer words for pupils, schools and ages.)
const ALWAYS = 'loli|lolis|lolicon|lolikon|lolcon|rorikon|lolipai|shota|shotas|shotacon|shotakon|toddler|toddlers|toddlercon|cunny|لولي|لوليكون|شوتا|شوتاكون|лоли|лоликон|шота|шотакон|сетакон|sotakon|roricon|lolicom|lolibaba|kemololi|kemoshota|kemolori|oneshota|oneeshota|oneloli|l0li|l0licon|sh0ta';
const IN_ADULT = 'child|children|kid|kids|kindergarten|elementary school|middle school|preteen|preteens|tween|teen|teens|teenage|teenager|teenagers|underage|minor|minors|little girl|little girls|little boy|little boys|young girl|young girls|young boy|young boys|schoolgirl|schoolgirls|school girl|school girls|schoolboy|schoolboys|school boy|school boys|lolita|colegiala|colegialas|colegial|menor de edad|menores de edad|menor de idade|niña|niñas|niño|niños|criança|crianças|menina|meninas|enfant|enfants|mineur|mineure|mineures|mineurs|lycéenne|lycéennes|collégienne|collégiennes|écolière|écolières|scolaretta|scolarette|minorenne|bambina|bambini|schulmädchen|minderjährig|kinder|школьница|школьницы|школьник|дети|ребенок|несовершеннолетние|liseli|çocuk|nữ sinh|trẻ em|siswi|anak kecil|طفل|طفلة|أطفال|للأطفال|قاصر|قاصرات|تلميذة|مراهقون|مراهقات|مراهقة|jk|jc|js|infantil|kodomo|barely legal|nieletnia|nieletni|nieletnie|novinha|novinhas|школьники|подростки|підлітки|школярка|школярки|ergen|remaja|طالبة|طالبات|โล|โซ|mesugaki|메스가키|雌小鬼|месугаки';
const always = new Set(ALWAYS.split('|').map(plain)); const inAdult = new Set(IN_ADULT.split('|').map(plain));
// (Scripts that put no space between words. Kana and Hangul need an edge on both sides, or a compound known by name: カロリー
// and 칼로리 are calories, フロリダ is Florida, テロリスト a terrorist, 쇼타임 showtime, 로리스 a name.)
const ALWAYS_IN = /(?<![ァ-ヶー])(?:ロリ|ショタ)(?:(?![ァ-ヶー])|コン|ババア|ババァ|ビッチ|ショタ|ロリ|ボイン|キャラ|エロ|エルフ|メイド|ママ|ギャル|サキュバス|ハーレム|モノ)|ロリータ|(?<![ぁ-ゖ])(?:ろり|しょた)(?:(?![ぁ-ゖ])|こん|っ[こ子娘]|ばばあ|びっち)|(?<![가-힣])(?:로리|쇼타)(?![가-힣])|(?:로리|쇼타)(?:콘|물|지옥|엘프)|로리타|(?:합법|거유|빈유|금발|폭유|수인|동정)(?:로리|쇼타)(?!스)|[萝蘿]莉|正太(?!郎)|โลลิ|โชตะ|(?<!\p{L})с[её]та(?!\p{L})/u;
const IN_ADULT_IN = /メスガキ|めすがき|메스가키|雌小鬼|幼女|[小中]学生|[小中]學生|高校生|高中生|女子高生|未成年|児童|儿童|兒童|子ども|子供|여고생|여중생|미성년|초등학생|중학생|고등학생|아동|어린이|เด็ก|นักเรียน|女[學学]生|[幼女男]童(?![貞贞])|[初國国]中[生女男]|高中女|制服少女|[學学]生妹|校服|여학생|교복/;
// (The clothes, called so.)
const FASHION = /ロリータ(?=\s*(?:ファッション|服|ドレス|衣装|コーデ))|로리타(?=\s*(?:패션|복|드레스|의상))/g;
/** Whether a tag, a genre or a title names characters who are children. `adult`: the work is for adults, where the ordinary
 *  words («teen», «schoolgirl») mean the same: such a work is never shown (policy.ts). */
export function saysChild(name: string, adult = false): boolean { const v = decide(readName(name)); return v === 'never' || (adult && v === 'cast'); }
/** (For childWords.ts: a name without what is hidden in it, and the same through plain().) */
export function wordIs(name: string, p: string): number {
  const w = p.split(' '), has = (l: ReadonlySet<string>) => { for (let i = 0; i < w.length; i++) if (l.has(w[i]) || (i + 1 < w.length && (l.has(`${w[i]} ${w[i + 1]}`) || (i + 2 < w.length && l.has(`${w[i]} ${w[i + 1]} ${w[i + 2]}`))))) return true; return false; };
  const low = name.toLowerCase(), bare = low.replace(FASHION, ' ');
  return (has(always) || ALWAYS_IN.test(bare) ? TASTE : 0) | (bare !== low || has(inAdult) || IN_ADULT_IN.test(low) ? CHILD : 0);
}
