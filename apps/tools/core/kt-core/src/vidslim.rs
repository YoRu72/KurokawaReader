//! yt-dlp's `-J` made small for the page: what src/video/ytdlp.ts reads, under yt-dlp's own names, and nothing else —
//! a video's answer is half a megabyte of addresses and headers, a channel's several. Shaping it is the page's work, on
//! the phone and here alike (its own copy in Rust had fallen behind: no automatic subtitles, no list's parts).
use crate::vidjson::J;

const TOP: &[&str] = &["_type", "id", "title", "thumbnail", "duration", "extractor_key", "webpage_url", "original_url", "uploader", "channel", "is_live", "upload_date", "timestamp", "playlist_count", "language", "_format_sort_fields", "live_status", "release_timestamp", "channel_url", "uploader_url"];
const FORMAT: &[&str] = &[
    "format_id", "vcodec", "acodec", "width", "height", "fps", "tbr", "vbr", "abr", "asr", "audio_channels", "ext", "protocol", "filesize", "filesize_approx", "dynamic_range", "format_note",
    "language_preference", "quality", "source_preference", "preference", "has_drm",
];
const ENTRY: &[&str] = &["_type", "id", "title", "url", "webpage_url", "original_url", "duration", "chapter", "chapter_number", "upload_date", "timestamp", "ie_key", "extractor_key", "channel", "uploader", "live_status", "release_timestamp"];

fn pick(o: &J, keys: &[&str]) -> Vec<(String, J)> {
    keys.iter().filter_map(|k| o.get(k).filter(|v| !matches!(v, J::Null)).map(|v| (k.to_string(), v.clone()))).collect()
}
/// The names, each with what it is: { "en": 1 }; 2: a machine translation (YouTube says it in the address), 3: there as .ass.
fn keys(o: &J, k: &str) -> Option<(String, J)> {
    let what = |v: &J| {
        let fs = v.as_arr().map(|x| x.to_vec()).unwrap_or_default();
        let has = |f: &J, k: &str, is: &dyn Fn(&str) -> bool| f.get(k).and_then(|x| x.as_str()).map(is).unwrap_or(false);
        if fs.iter().any(|f| has(f, "ext", &|e| e == "ass")) {
            3.0
        } else if !fs.is_empty() && fs.iter().all(|f| has(f, "url", &|u| u.contains("&tlang=") || u.contains("?tlang="))) {
            2.0
        } else {
            1.0
        }
    };
    match o.get(k) {
        Some(J::Obj(m)) => Some((k.to_string(), J::Obj(m.iter().map(|(n, v)| (n.clone(), J::num(what(v)))).collect()))),
        _ => None,
    }
}
/// One small picture of a list's entry (the narrowest of 160 or more across), under yt-dlp's own name for it.
fn picture(e: &J) -> Option<(String, J)> {
    let xs = e.get("thumbnails")?.as_arr()?;
    let wide = |t: &J| match t.get("width") {
        Some(J::Num(n, _)) => *n,
        _ => 0.0,
    };
    let best = xs.iter().filter(|t| wide(t) >= 160.0).min_by(|a, b| wide(a).total_cmp(&wide(b))).or_else(|| xs.first())?;
    Some(("thumbnails".into(), J::Arr(vec![J::Obj(pick(best, &["url", "width"]))])))
}
fn entry(e: &J) -> J {
    if !matches!(e, J::Obj(_)) {
        return J::Null;
    }
    let mut out = pick(e, ENTRY);
    out.extend(picture(e));
    if let Some(xs) = e.get("entries").and_then(|x| x.as_arr()) {
        out.push(("entries".into(), J::Arr(xs.iter().map(entry).collect())));
    }
    // (One read in full: its `url` is the media file's, its page is `webpage_url` — the page needs to know which it is.)
    if e.get("formats").and_then(|x| x.as_arr()).is_some() {
        out.push(("formats".into(), J::Arr(Vec::new())));
    }
    J::Obj(out)
}

pub fn slim(j: &J) -> J {
    let mut out = pick(j, TOP);
    if j.get("entries").is_some() {
        out.extend(picture(j));
    }
    if let Some(xs) = j.get("entries").and_then(|x| x.as_arr()) {
        out.push(("entries".into(), J::Arr(xs.iter().map(entry).collect())));
    }
    if let Some(fs) = j.get("formats").and_then(|x| x.as_arr()) {
        let one = |f: &J| {
            let mut o = pick(f, FORMAT);
            // (Whether it has an address, not the address: a kilobyte each.)
            for k in ["url", "manifest_url"] {
                if f.get(k).map(|u| u.truthy()).unwrap_or(false) {
                    o.push((k.to_string(), J::s("-")));
                }
            }
            J::Obj(o)
        };
        out.push(("formats".into(), J::Arr(fs.iter().filter(|f| matches!(f, J::Obj(_))).map(one).collect())));
    }
    out.extend(["subtitles", "automatic_captions"].iter().filter_map(|k| keys(j, k)));
    if let Some(cs) = j.get("chapters").and_then(|x| x.as_arr()) {
        out.push(("chapters".into(), J::Arr(cs.iter().map(|c| J::Obj(pick(c, &["title", "start_time", "end_time"]))).collect())));
    }
    J::Obj(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vidjson::parse;

    #[test]
    fn video() {
        let j = parse(r#"{"id":"abc","title":"A ✓","duration":212,"extractor_key":"Youtube","description":"long","uploader":null,"channel":"C","_format_sort_fields":["quality"],"upload_date":"20260412","subtitles":{"en":[{"url":"u"}],"ja":[{"ext":"vtt"},{"ext":"ass"}]},"automatic_captions":{"ar":[{"url":"u?a=1&tlang=ar"}]},"chapters":[{"title":"x","start_time":0,"end_time":9.5,"more":1},{}],"http_headers":{"a":"b"},
          "formats":[{"format_id":"137","url":"https://x/very/long","vcodec":"avc1","acodec":"none","height":1080,"width":1920,"http_headers":{"a":"b"},"fragments":[1,2]},{"format_id":"9","manifest_url":"m","has_drm":true}]}"#).unwrap();
        assert_eq!(slim(&j).to_json(), r#"{"id":"abc","title":"A ✓","duration":212,"extractor_key":"Youtube","channel":"C","upload_date":"20260412","_format_sort_fields":["quality"],"formats":[{"format_id":"137","vcodec":"avc1","acodec":"none","width":1920,"height":1080,"url":"-"},{"format_id":"9","has_drm":true,"manifest_url":"-"}],"subtitles":{"en":1,"ja":3},"automatic_captions":{"ar":2},"chapters":[{"title":"x","start_time":0,"end_time":9.5},{}]}"#);
    }

    #[test]
    fn channel() {
        let j = parse(r#"{"_type":"playlist","title":"C","webpage_url":"https://p","entries":[{"_type":"playlist","title":"C - Shorts","webpage_url":"https://p/shorts","entries":[{"_type":"url","id":"s1","url":"https://s1","title":"S","view_count":3,"ie_key":"Youtube","thumbnails":[{"url":"t1","width":120,"height":90},{"url":"t3","width":336},{"url":"t2","width":168}]}]},null,{"id":"m","url":"https://cdn/m","webpage_url":"https://p/m","formats":[{"format_id":"1"}]}]}"#).unwrap();
        assert_eq!(slim(&j).to_json(), r#"{"_type":"playlist","title":"C","webpage_url":"https://p","entries":[{"_type":"playlist","title":"C - Shorts","webpage_url":"https://p/shorts","entries":[{"_type":"url","id":"s1","title":"S","url":"https://s1","ie_key":"Youtube","thumbnails":[{"url":"t2","width":168}]}]},null,{"id":"m","url":"https://cdn/m","webpage_url":"https://p/m","formats":[]}]}"#);
    }
}
