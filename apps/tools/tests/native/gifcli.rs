// The app's GIF encoder (desktop-tauri/src-tauri/src/gifenc.rs) as a small command, for tests/gifenc.cjs only — the
// same code the PC shell runs (vtgif.rs), fed raw RGBA frames on stdin:
//   gifcli <width> <height> <fps> <smaller|balanced|best> <loops|once> <out.gif> [motion lossy fast]  < frames.rgba
// It prints one JSON line: frames in and out, palettes, bytes, delays, milliseconds.
#[path = "../../desktop-tauri/src-tauri/src/gifenc.rs"]
mod gifenc;

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 7 {
        eprintln!("gifcli <width> <height> <fps> <quality> <loops|once> <out.gif> < frames.rgba");
        std::process::exit(2);
    }
    let w: u16 = a[1].parse().expect("width");
    let h: u16 = a[2].parse().expect("height");
    let fps: f64 = a[3].parse().expect("fps");
    let loops = if a[5] == "once" { None } else { Some(a[5].parse::<u16>().expect("loops")) };
    // (Optional: motion quality, lossy amount, «fast».)
    let motion = a.get(7).and_then(|x| x.parse::<u8>().ok());
    let lossy = a.get(8).and_then(|x| x.parse::<u8>().ok());
    let fast = a.get(9).map(|x| x == "fast").unwrap_or(false);
    let opt = gifenc::Options { quality: gifenc::Quality::parse(&a[4]), loops, motion, lossy, fast };
    let t0 = std::time::Instant::now();
    let f = std::fs::File::create(&a[6]).expect("out");
    let stdin = std::io::stdin();
    let (_, st) = gifenc::encode_raw(std::io::BufReader::with_capacity(1 << 20, stdin.lock()), std::io::BufWriter::new(f), w, h, fps, opt, |_| true).expect("encode");
    let ms = t0.elapsed().as_secs_f64() * 1000.0;
    let delays: Vec<String> = st.delays.iter().map(|d| d.to_string()).collect();
    println!("{{\"framesIn\":{},\"framesOut\":{},\"local\":{},\"reused\":{},\"bytes\":{},\"ms\":{:.1},\"delays\":[{}]}}", st.frames_in, st.frames_out, st.local_palettes, st.reused_palettes, st.bytes, ms, delays.join(","));
}
