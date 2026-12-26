import { TAG_NAMES } from './tagNames';

export type TagGroup = 'genre' | 'theme' | 'format' | 'content' | 'audience' | 'story' | 'world' | 'mood' | 'more';
export interface Tag {
  id: string; group: TagGroup;
  cat?: string;
  md?: string;
  genre?: string; al?: string;
  adult?: boolean;
  rating?: 'suggestive' | 'erotica' | 'explicit';
  young?: 'never' | 'cast';
  spoiler?: boolean;
}
export const mayName = (x: Tag, adult: boolean): boolean => adult || !(x.adult || x.young === 'never' || x.id === 'adult-cast');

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
const RATING: Record<string, Tag['rating']> = { ecchi: 'suggestive', mature: 'suggestive', smut: 'erotica', 'teens-love': 'erotica', adult: 'explicit', hentai: 'explicit' };
const MILD = set('armpits feet flat-chest large-breasts lingerie stockings sweat swimsuit virginity');

const LANGS = ['en', 'ar', 'ja', 'ko', 'zh'];
export const NAMES: ReadonlyMap<string, readonly string[]> = new Map(TAG_NAMES.trim().split('\n').map((l) => { const [id, ...n] = l.split('|'); return [id, n] as const; }));
export function tagName(id: string, lang: string): string { const n = NAMES.get(id === 'type:webtoon' ? 'long-strip' : id); return n?.[Math.max(0, LANGS.indexOf(lang.slice(0, 2)))] ?? own?.name(id) ?? id; }
export interface OwnTags {
  tag(id: string): Tag | undefined; name(id: string): string | undefined; ids(label: string): readonly string[] | null; at?: () => number;
  find(text: string, o: { adult: boolean; near: boolean }): { id: string; name: string; by?: string }[];
}
let own: OwnTags | null = null;
let turn = 0;
export const setOwnTags = (o: OwnTags | null): void => { own = o; turn += 1e9; };
export const ownAt = (): number => turn + (own?.at?.() ?? 0);
export const ownIds = (label: string): readonly string[] | null => own?.ids(label) ?? null;
export const ownFind = (text: string, o: { adult: boolean; near: boolean }): { id: string; name: string; by?: string }[] => own?.find(text, o) ?? [];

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

