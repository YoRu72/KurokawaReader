package app.kurokawa.tools;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The file jobs under way — copies, moves, deletes, archives, locking, transfers, the storage's analysis —, whoever runs
 * them: how far, how fast and how long is left (put into the events the page gets, too), and what the notification says
 * of them while the app is left (KtFileService shows it). Plain Java, tested on a computer (tests/native/filework.sh).
 */
final class KtFileWork {
    private KtFileWork() {}

    static final class Live {
        final String id, kind; final Runnable stop; final KtPace pace = new KtPace(); final long began;
        long done, total, speed = -1, eta = -1; long files, ofFiles; boolean asking;
        Live(String id, String kind, Runnable stop, long now) { this.id = id; this.kind = kind; this.stop = stop; began = now; }
    }
    /** How a job ended: what the «finished» line needs. */
    static final class Ended { final String kind; final String status; final long took, files; final int failed; Ended(String kind, String status, long took, long files, int failed) { this.kind = kind; this.status = status; this.took = took; this.files = files; this.failed = failed; } }
    interface Shown { /** Something changed; `end` when a job just ended. */ void changed(Ended end); }

    private static final Map<String, Live> LIVE = new LinkedHashMap<>();
    static volatile Shown shown = null;
    private static void say(Ended e) { Shown s = shown; if (s != null) try { s.changed(e); } catch (Throwable ignored) {} }
    private static long now() { return System.nanoTime() / 1_000_000; }

    static void begin(String id, String kind, Runnable stop) { synchronized (LIVE) { LIVE.put(id, new Live(id, kind, stop, now())); } say(null); }
    /** Its end — also when its thread died without saying one. Twice is once. */
    static void end(String id, String status, long files, int failed) {
        Live l; synchronized (LIVE) { l = LIVE.remove(id); }
        if (l != null) say(new Ended(l.kind, status, now() - l.began, files, failed));
    }
    static boolean any() { synchronized (LIVE) { return !LIVE.isEmpty(); } }
    static List<Live> live() { synchronized (LIVE) { return new ArrayList<>(LIVE.values()); } }
    /** Every job told to stop; each ends as a job cancelled on the page does. */
    static void stopAll() { for (Live l : live()) if (l.stop != null) try { l.stop.run(); } catch (Throwable ignored) {} }

    /** A progress event on its way to the page: taken note of, and given its speed and time left. */
    static void paced(String id, JSONObject ev) { paced(id, ev, now()); }
    static void paced(String id, JSONObject ev, long at) {
        Live l; synchronized (LIVE) { l = LIVE.get(id); } if (l == null) return;
        synchronized (l) {
            l.asking = false; l.done = ev.optLong("done"); l.total = ev.optLong("total"); l.files = ev.optLong("files"); l.ofFiles = ev.optLong("ofFiles");
            long[] p = l.pace.tell(at / 1000.0, l.done, l.total); l.speed = p[0]; l.eta = p[1];
        }
        try { if (l.speed >= 0) ev.put("speed", l.speed); if (l.eta >= 0) ev.put("eta", l.eta); } catch (JSONException ignored) {}
        say(null);
    }
    /** `to` heard through here: each event of the job noted, its end the job's end. */
    static KtFileJobs.Events watch(String id, KtFileJobs.Events to) {
        return (ev) -> {
            String st = ev.optString("status");
            if ("progress".equals(st)) paced(id, ev);
            else if ("conflict".equals(st)) { Live l; synchronized (LIVE) { l = LIVE.get(id); } if (l != null) { synchronized (l) { l.asking = true; l.pace.rest(); l.speed = l.eta = -1; } say(null); } }
            else end(id, st, ev.optLong("files"), ev.optJSONArray("failed") == null ? 0 : ev.optJSONArray("failed").length());
            to.on(ev);
        };
    }

    /* ---------- the words ---------- */

    /** What the notification shows: `pct` -1 when how far is not known. */
    static final class Note { String title, text; /** Null: nothing under way can be stopped. */ String cancel; int pct = -1; boolean asking; }

    static Note note(String lang) {
        List<Live> all = live(); if (all.isEmpty()) return null;
        String[] w = words(lang); Note n = new Note(); long done = 0, total = 0, files = 0, ofFiles = 0, speed = 0, eta = -1; boolean far = true; Live first = all.get(0);
        for (Live l : all) synchronized (l) { done += l.done; total += l.total; files += l.files; ofFiles += l.ofFiles; if (l.total <= 0 && l.ofFiles <= 0) far = false; if (l.speed > 0) speed += l.speed; if (l.eta > eta) eta = l.eta; if (l.asking) n.asking = true; }
        boolean canStop = false; for (Live l : all) canStop |= l.stop != null;
        n.title = all.size() == 1 ? kind(first.kind, lang) : w[MANY].replace("{n}", num(all.size())); n.cancel = !canStop ? null : all.size() == 1 ? w[CANCEL] : w[CANCEL_ALL];
        if (n.asking) { n.text = w[ASKING]; return n; }
        StringBuilder t = new StringBuilder();
        if (total > 0) add(t, bytes(done) + " / " + bytes(total)); else if (done > 0) add(t, bytes(done)); else if (files > 0) add(t, w[FILES].replace("{n}", num(files) + (ofFiles > 0 ? " / " + num(ofFiles) : "")));
        if (speed > 0) add(t, w[SPEED].replace("{n}", bytes(speed)));
        if (eta >= 0) add(t, w[LEFT].replace("{t}", time(eta, w)));
        n.text = t.toString(); if (far) { long a = total > 0 ? done : files, b = total > 0 ? total : ofFiles; n.pct = (int) Math.min(100, a * 100 / b); }
        return n;
    }
    /** The line of a job that ended while the app was away: {title, text}; null when there is nothing worth saying. */
    static String[] finished(Ended e, String lang) {
        if (e == null || e.took < 8000 || e.kind.equals("analyze") || e.kind.equals("duplicates") || e.kind.equals("test") || e.kind.equals("check")) return null;
        String[] w = words(lang); String k = kind(e.kind, lang);
        if (e.status.equals("done")) return new String[] { w[e.failed > 0 ? PARTLY : DONE].replace("{w}", k), e.failed > 0 ? w[NOT_DONE].replace("{n}", num(e.failed)) : e.files > 0 ? w[FILES].replace("{n}", num(e.files)) : "" };
        return e.status.equals("failed") ? new String[] { w[FAILED].replace("{w}", k), "" } : null;
    }
    private static void add(StringBuilder b, String s) { if (b.length() > 0) b.append(" · "); b.append(s); }
    private static String num(long n) { return String.format(Locale.US, "%,d", n); }
    /** The page's formatBytes: 1024 by 1024, one decimal under ten, kept left to right inside a line of Arabic. */
    static String bytes(long b) {
        String[] u = { "KB", "MB", "GB", "TB" }; if (b < 1024) return "\u2066" + b + " B\u2069"; double n = b; int i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
        return "\u2066" + String.format(Locale.US, n < 10 ? "%.1f" : "%.0f", n) + " " + u[i] + "\u2069";
    }
    private static String time(long s, String[] w) {
        long h = s / 3600, m = s % 3600 / 60; if (h == 0 && m == 0) return s + w[SEC]; if (h == 0) return (s >= 120 ? Math.round(s / 60.0) : m) + w[MIN];
        return h + w[HOUR] + (m > 0 ? " " + m + w[MIN] : "");
    }

    private static final int CANCEL = 0, CANCEL_ALL = 1, ASKING = 2, MANY = 3, FILES = 4, SPEED = 5, LEFT = 6, SEC = 7, MIN = 8, HOUR = 9, DONE = 10, PARTLY = 11, FAILED = 12, NOT_DONE = 13, CHANNEL = 14, CHANNEL_DONE = 15;
    private static final String[] EN = { "Cancel", "Cancel all", "Waiting for your answer", "{n} file jobs", "{n} files", "{n}/s", "{t} left", " s", " min", " h", "{w} finished", "{w} finished with errors", "{w} failed", "Not done: {n}", "File jobs", "Finished file jobs" };
    private static final String[] AR = { "إلغاء", "إلغاء الكل", "في انتظار إجابتك", "مهام الملفات: {n}", "الملفات: {n}", "{n}/ث", "بقي {t}", " ث", " د", " س", "اكتمل {w}", "اكتمل {w} مع أخطاء", "تعذّر {w}", "لم يكتمل: {n}", "مهام الملفات", "مهام الملفات المكتملة" };
    private static final String[] JA = { "キャンセル", "すべてキャンセル", "回答を待っています", "ファイルのジョブ: {n} 件", "ファイル {n} 個", "{n}/秒", "残り {t}", " 秒", " 分", " 時間", "{w}が完了しました", "{w}が完了しました（エラーあり）", "{w}に失敗しました", "未完了: {n} 件", "ファイルのジョブ", "完了したファイルのジョブ" };
    private static final String[] KO = { "취소", "모두 취소", "답변을 기다리는 중", "파일 작업 {n}개", "파일 {n}개", "{n}/초", "{t} 남음", "초", "분", "시간", "{w} 완료", "{w} 완료(오류 있음)", "{w} 실패", "완료하지 못함: {n}개", "파일 작업", "완료된 파일 작업" };
    private static final String[] ZH = { "取消", "全部取消", "正在等待你的选择", "{n} 个文件任务", "{n} 个文件", "{n}/秒", "剩余 {t}", " 秒", " 分钟", " 小时", "{w}已完成", "{w}已完成，但有错误", "{w}失败", "未完成：{n} 项", "文件任务", "已完成的文件任务" };
    private static String[] words(String lang) { switch (lang == null ? "" : lang) { case "ar": return AR; case "ja": return JA; case "ko": return KO; case "zh": return ZH; default: return EN; } }
    static String channel(String lang, boolean done) { return words(lang)[done ? CHANNEL_DONE : CHANNEL]; }

    /** The kinds, in the languages' order: en, ar, ja, ko, zh. */
    private static final Map<String, String[]> KINDS = new LinkedHashMap<>();
    static {
        KINDS.put("copy", new String[] { "Copying files", "نسخ الملفات", "ファイルのコピー", "파일 복사", "复制文件" });
        KINDS.put("move", new String[] { "Moving files", "نقل الملفات", "ファイルの移動", "파일 이동", "移动文件" });
        KINDS.put("delete", new String[] { "Deleting files", "حذف الملفات", "ファイルの削除", "파일 삭제", "删除文件" });
        KINDS.put("extract", new String[] { "Extracting", "استخراج الأرشيف", "アーカイブの展開", "압축 풀기", "解压缩" });
        KINDS.put("pack", new String[] { "Making an archive", "إنشاء الأرشيف", "アーカイブの作成", "압축 파일 만들기", "创建压缩包" });
        KINDS.put("test", new String[] { "Testing an archive", "فحص الأرشيف", "アーカイブの検査", "압축 파일 검사", "检测压缩包" });
        KINDS.put("lock", new String[] { "Locking files", "قفل الملفات", "ファイルのロック", "파일 잠금", "锁定文件" });
        KINDS.put("unlock", new String[] { "Unlocking files", "فتح قفل الملفات", "ファイルのロック解除", "파일 잠금 해제", "解锁文件" });
        KINDS.put("download", new String[] { "Downloading from a storage", "التنزيل من وحدة التخزين", "ストレージからのダウンロード", "저장소에서 다운로드", "从存储下载" });
        KINDS.put("upload", new String[] { "Uploading to a storage", "الرفع إلى وحدة التخزين", "ストレージへのアップロード", "저장소로 업로드", "上传到存储" });
        KINDS.put("analyze", new String[] { "Analyzing storage", "تحليل التخزين", "ストレージの分析", "저장 공간 분석", "分析存储空间" });
        KINDS.put("check", new String[] { "Checking files", "فحص الملفات", "ファイルの確認", "파일 확인", "检查文件" });
        KINDS.put("duplicates", new String[] { "Looking for duplicates", "البحث عن الملفات المكررة", "重複ファイルの検索", "중복 파일 찾기", "查找重复文件" });
    }
    static String kind(String k, String lang) { String[] w = KINDS.get(k); if (w == null) w = KINDS.get("copy"); int i = java.util.Arrays.asList("en", "ar", "ja", "ko", "zh").indexOf(lang); return w[Math.max(0, i)]; }
}
