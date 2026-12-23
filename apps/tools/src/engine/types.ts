// What a download is, wherever its bytes come from — a plain file over HTTP, a torrent (a magnet or a .torrent
// file), a debrid service's link — and however the platform fetches it: the app's own engine on Android
// (libtorrent, the multi-connection downloader), aria2c beside the desktop app, a remote aria2 the user
// points the app at, or the browser's own download on the web. The views speak this and nothing else.

export type TaskState = 'queued' | 'metadata' | 'downloading' | 'seeding' | 'paused' | 'done' | 'failed' | 'checking';
export type TaskKind = 'http' | 'torrent' | 'debrid' | 'video';

/** Where the bytes come from. Exactly one of the three is set. */
export interface TaskSource {
  /** A direct link (http/https/ftp). */
  url?: string;
  /** A magnet link. */
  magnet?: string;
  /** A .torrent file's bytes, base64. */
  torrent?: string;
  /** Headers the link needs (a referer, a cookie, a debrid token). */
  headers?: Record<string, string>;
}

export interface TaskFile {
  index: number;
  /** Path inside the download (relative; a single-file torrent's name). */
  path: string;
  size: number;
  done: number;
  /** 0 = skipped, 1 = normal, 2 = high (the file being streamed). */
  priority: 0 | 1 | 2;
}

export interface Task {
  id: string;
  kind: TaskKind;
  /** The name shown: the torrent's, the file's, the link's last part until the server says. */
  name: string;
  source: TaskSource;
  /** The folder the download lands in (a path, or a content: URI on Android). */
  dir: string;
  state: TaskState;
  done: number;
  total: number;
  downSpeed: number;
  upSpeed: number;
  /** Seconds left, when known. */
  eta?: number;
  peers?: number;
  seeds?: number;
  connections?: number;
  infoHash?: string;
  /** Paused by the app itself — no Wi-Fi («metered»), a low battery («battery») —, resumed when that passes. */
  heldBy?: string;
  files: TaskFile[];
  /** Sequential piece order (so the file plays while it comes). */
  sequential?: boolean;
  error?: string;
  /** Waiting to ask the server again (a busy answer, no connection): until when (ms since 1970), and why — «HTTP 503», «net» (D4). */
  retryAt?: number; retryWhy?: string;
  addedAt: number;
  doneAt?: number;
  /** What added it: a search add-on, a page, the user — for the list's groups and the anime add-on's tracking. */
  /** The ranges the connections are fetching (plain files): what the details page draws. */
  segments?: { start: number; pos: number; end: number; speed?: number; active: boolean; worker: number }[];
  /** A torrent's pieces in a hundred stretches (a digit 0–9 each: how much of it is here), and the pieces here of all. */
  pieceMap?: string; numPieces?: number; havePieces?: number;
  /** A torrent's video file whose head and tail are here: playable while the rest comes. */
  readyFile?: number;
  meta?: { kind?: 'subtitle' | 'apk' | 'video' | 'trailer'; lang?: string; archive?: string; debrid?: string; addon?: string; title?: string; episode?: number; batch?: boolean; anilistId?: number; imdbId?: string; /** Played from a media server (Videos → Servers): its id and the item's there — what it is told of progress and the watched mark (src/media/report.ts). */ srv?: string; srvItem?: string; cover?: string; /** A line of the show's synopsis (the pause overlay). */ synopsis?: string; season?: number; quality?: string; provider?: string; hash?: string; fileIdx?: number; /** Its fingerprint, when the add-on told one (subs/fileHash.ts). */ videoHash?: string; /** The next episode, fetched ahead while one plays (streams/ahead.ts): its end is not said like a download's. */ prefetched?: boolean; /** A stream's own file name and size (its add-on's hints), for subtitle lookups. */ filename?: string; videoSize?: number; /** Was running when the app died (the engine marks it at start; cleared when resumed or dismissed). */ interrupted?: boolean;
    /** A Hugging Face file: its repository, and the SHA-256 it is checked against when done. */
    hf?: string; sha256?: string;
    /** Waits for Wi-Fi (Android); not retried when it fails; a hidden file (a dot name); waits for the schedule's window. */
    /** The extractor failed on a link that is a file: tried once as a plain download (downloads/fallback.ts), and this is that try. */ directTried?: boolean; directRetry?: boolean; wifiOnly?: boolean; noRetry?: boolean; hidden?: boolean; later?: boolean; /** Paused by the «later» scheduler (or added paused to wait for its window): what it resumes when the window opens. */ schedPaused?: boolean; /** Started by hand (or by its own clock) while the window was shut: not paused by the scheduler until the window has opened again. */ schedSkip?: boolean; cookieJar?: string;
    /** A stream fetched piece by piece (HLS): the pieces here of all, and the phase (variant, pieces, join, remux). */
    hls?: boolean; frag?: number; frags?: number; phase?: string;
    /** A finished video: the languages whose subtitles the site refused; being asked for again now. */
    subsMissed?: string[]; subsTrying?: boolean;
    /** The queue's own marks (KtVideoNext.java, vtnext.rs): saved without its cover, tags or chapters; the newer yt-dlp it needed; the one before it went back to. */ extrasMissed?: boolean; /** A stream on the air, taken from now or from its beginning; one stopped by hand, or cut off: what came was kept. */ live?: 'now' | 'start'; livePart?: boolean; liveCut?: boolean; /** Begins by itself then (video/live.ts). */ soon?: number; healed?: string; wentBack?: string;
    /** (AN3) An anime download's files by episode (file index → episodes; [] an extra or another show's file), kept at add. */
    fileEps?: Record<string, number[]>;
    /** (AN3) Each file's path under the folder by the layout (index → relative path), placed by the engine where it can; `placed` once done (the phone's engine). */
    placePaths?: Record<string, string>; placed?: boolean;
    /** A video download's live facts from yt-dlp: resolution, codecs, container, approximate size, length in seconds. */
    res?: string; vcodec?: string; acodec?: string; ext?: string; sizeApprox?: number; duration?: number;
    /** The DHT was asked (turned on for the session) because no peer came by the trackers. */
    dhtFallback?: boolean;
    /** A MEGA file: its key (decrypted as it comes), its link, its handle and the folder it is in. */
    megaKey?: string; mega?: string; megaHandle?: string; megaFolder?: string;
    /** A Google Drive file's id (its address renewed from it), the link it came from, its resource key, a Doc's kind. */
    gdrive?: string; gdriveLink?: string; gdriveRk?: string; gdriveDoc?: string };
  /** Which engine holds it (the platform's, 'aria2' for a remote aria2, 'browser'). */
  engine: EngineId;
}

export type EngineId = 'native' | 'aria2' | 'browser';

export interface AddOptions {
  source: TaskSource;
  dir?: string;
  name?: string;
  sequential?: boolean;
  /** Files to take (indexes); the rest skipped. Undefined: all. */
  files?: number[];
  /** Connections for an HTTP download (the engine's default otherwise). */
  connections?: number;
  meta?: Task['meta'];
  /** Start paused (to pick files once the metadata is here). */
  paused?: boolean;
  /** A page for yt-dlp (the Video add-on): the format chosen and what the list shows. */
  video?: { format?: string; title?: string; site?: string; label?: string; audioOnly?: boolean; container?: string; subs?: string; thumbnail?: string; playlistIndex?: number; /** Several videos on the one page: which of them (from 1). */ item?: number; embedThumb?: boolean; sponsorblock?: boolean; headers?: Record<string, string>; outName?: string;
    /** Chapters kept in the file; the file name's pattern (yt-dlp's); only a part («1:00-2:30»); a browser's cookies (desktop). */
    chapters?: boolean; template?: string; section?: string; cookies?: string;
    /** Parts by chapter name (a regular expression), the file split by its chapters, the sponsor segments' mode and categories. */
    chapterMatch?: string; splitChapters?: boolean; sponsorMode?: 'off' | 'remove' | 'mark'; sponsorCats?: string;
    /** Two subtitle languages («en,ar») merged into one bilingual .srt beside the file. */
    bilingual?: string;
    /** Sidecars: yt-dlp's info.json written (for the .nfo), the thumbnail kept beside the file as a .jpg. */
    infoJson?: boolean; cover?: boolean; comments?: boolean; liveChat?: boolean;
    /** What to get, as yt-dlp's finished argument list (src/downloads/videoArgs.ts builds it; the engine only vets it and adds the folder), the size the page said (for one bar over video and audio), and the audio format (for the phase's words). */
    args?: string[]; expect?: number; audioFmt?: string; /** The playlist's title, for a name of «Playlist / NN - Title». */ playlistTitle?: string;
    /** The cookie jar (a saved signed-in state) this download uses. */
    cookieJar?: string;
    /** The shell's name for the page read moments ago (the chooser's): the download reads it instead of asking the site again, when still fresh. */
    infoId?: string;
    /** The finished file's SHA-256 (when deduplication is on), and whether it became a link to an identical file. */
    linked?: boolean;
    /** The video's name in the archive of what was downloaded (video/archiveKey.ts), and what it is called when it is only a part.
     *  Subtitles fetched after the video, one language at a time: which, and the arguments for them. */
    vkey?: string; subsLater?: string[]; subsArgs?: string[] };
}

export interface Limits { down: number; up: number; /** bytes/s; 0 = unlimited */ }

export interface TorrentDetail { peers?: { ip: string; client: string; down: number; up: number; progress: number; total: number; utp: boolean }[]; trackers?: { url: string; tier: number; state: 'working' | 'updating' | 'failing' | 'waiting'; message: string; fails: number; /** (0.21 P9) its own address when the engine got it by the DoH chain's */ name?: string; /** what found its name: a DoH answer code, or «engine» */ dns?: string }[]; seeds?: number; peersConnected?: number; seedsInSwarm?: number; peersInSwarm?: number; ratio?: number; limitDown?: number; limitUp?: number }
/** One torrent's metadata, fetched before the download is added (to pick files, to see the size). */
export interface TorrentInfo { name: string; infoHash: string; total: number; files: { index: number; path: string; size: number }[] }

/** The engine of one platform. Every method may throw a plain Error with a message for the user. */
export interface Engine {
  readonly id: EngineId;
  /** What this engine can do here. */
  readonly can: { torrents: boolean; http: boolean; stream: boolean; limits: boolean; pickFiles: boolean; pause: boolean; seeding: boolean };
  list(): Promise<Task[]>;
  add(o: AddOptions): Promise<Task>;
  pause(id: string): Promise<void>;
  /** `anyway`: «Download now» on one held by the app (Wi‑Fi only on mobile data, a low battery) — the phone's engine only. */
  resume(id: string, anyway?: boolean): Promise<void>;
  /** The task gone; `deleteFiles` takes its files off the disk too. */
  remove(id: string, deleteFiles: boolean): Promise<void>;
  setFiles?(id: string, priorities: (0 | 1 | 2)[]): Promise<void>;
  setSequential?(id: string, on: boolean): Promise<void>;
  /** A torrent up close: its peers, trackers, swarm counts and own limits. */
  torrentDetail?(id: string): Promise<TorrentDetail>;
  /** Its files checked again against their hashes. */
  recheck?(id: string): Promise<void>;
  /** Every tracker and the DHT asked for peers now. */
  reannounce?(id: string): Promise<void>;
  /** Trackers added to one torrent; how many were new. */
  addTrackers?(id: string, urls: string[]): Promise<number>;
  /** This download's own speed limits (bytes/s; 0 = none). */
  setTaskLimits?(id: string, down: number, up: number): Promise<void>;
  setLimits?(l: Limits): Promise<void>;
  /** A new address for a file download whose link ran out: the same file, gone on from where it stopped. */
  setUrl?(id: string, url: string, headers?: Record<string, string>): Promise<void>;
  /** Moved in the queue: -1 up, +1 down, -2 to the top, +2 to the bottom. */
  move?(id: string, how: -2 | -1 | 1 | 2): Promise<void>;
  /** The metadata of a magnet or .torrent, without adding it. */
  torrentInfo?(source: TaskSource): Promise<TorrentInfo>;
  /** A local address the file can be played from while it comes (range requests served from the pieces). */
  streamUrl?(id: string, fileIndex: number): Promise<string>;
  /** Told of every change (progress, state); returns the way to stop listening. */
  onChange(fn: (tasks: Task[]) => void): () => void;
  /** Opens the finished file (or its folder) with the system. */
  open?(id: string, fileIndex?: number): Promise<void | { opened?: boolean; dir?: string }>;
  /** The download renamed — the file on disk, extension included (a torrent of many files: its folder); the name kept. */
  rename?(id: string, name: string): Promise<string>;
}
