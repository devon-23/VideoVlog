const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("../config");
const { ffmpeg, getDuration, mapLimit } = require("./ff");
const { HIGHLIGHT_SECONDS } = require("./scan");
const { escapeDrawtext } = require("../text/textRenderer");

const { width, height, fps } = config.profiles.youtube;

const FONT = "/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf";
const ENDING = path.join(__dirname, "../../assets/ending.mov");

const CARD_SECONDS = 1.6;
const SONG_OVERLAP = 2;
const MUSIC_VOLUME = 0.35;

const MONTHS = [
    "january", "february", "march", "april", "may", "june", "july",
    "august", "september", "october", "november", "december"
];


// Same look as the quotes: lowercase, ending in . ? or !
function style(text){

    const lower = text.trim().toLowerCase();

    return /[.?!]$/.test(lower) ? lower : `${lower}.`;

}


const clip = (vlog, start, seconds) =>
    ({ file: vlog.file, start, seconds });

const card = (text, fontsize = 110) =>
    ({ text: style(text), fontsize, seconds: CARD_SECONDS });

const ending = (text, seconds) =>
    ({ file: ENDING, start: 0, seconds, text: style(text), fontsize: 110 });


function plural(count, word){
    return `${count} ${word}${count === 1 ? "" : "s"}`;
}


function getCountedStats(vlogs){

    const minutes = Math.round(
        vlogs.reduce((sum, v) => sum + v.duration, 0) / 60
    );

    const perMonth = {};

    vlogs.forEach(v => {
        const month = Number(v.date.slice(5, 7)) - 1;
        perMonth[month] = (perMonth[month] ?? 0) + 1;
    });

    const most = Math.max(...Object.values(perMonth));

    const busiest = Object.keys(perMonth)
        .filter(month => perMonth[month] === most);

    return [
        plural(vlogs.length, "vlog"),
        `${plural(minutes, "minute")} of memories`,
        // a tie has no single winner, so leave it out
        ...(busiest.length === 1
            ? [`most vlogs: ${MONTHS[busiest[0]]}`]
            : [])
    ];

}


function planHighlights(plan, vlogs, endingSeconds){

    // Stats only make it into the video once they've been confirmed
    const confirmed = plan.stats.filter(stat => stat.confirmed === true);
    const segments = [card(String(plan.year), 220)];

    MONTHS.forEach((name, i) => {

        const picks = vlogs.filter(v =>
            v.highlight && Number(v.date.slice(5, 7)) === i + 1
        );

        const stats = confirmed.filter(stat => stat.month === i + 1);

        if(picks.length === 0 && stats.length === 0)
            return;

        segments.push(
            card(name, 160),
            ...picks.map(v =>
                clip(v, v.highlightStart, HIGHLIGHT_SECONDS)
            ),
            ...stats.map(stat => card(stat.text))
        );

    });

    segments.push(
        ...getCountedStats(vlogs).map(text => card(text)),
        ...confirmed
            .filter(stat => !stat.month)
            .map(stat => card(stat.text)),
        ending(`that was ${plan.year}`, endingSeconds)
    );

    return segments;

}


function planDays(plan, vlogs, endingSeconds){

    const best = new Map();

    vlogs.forEach(v => {
        if(!best.has(v.date) || v.score > best.get(v.date).score)
            best.set(v.date, v);
    });

    return [
        card(String(plan.year), 220),
        ...[...best.values()].map(v => clip(v, v.dayStart, 1)),
        ending(`that was ${plan.year}`, endingSeconds)
    ];

}


// Finished pieces are kept, so changing one clip only re-renders that clip
async function renderSegment(segment, folder){

    const name = crypto
        .createHash("sha1")
        .update(JSON.stringify([segment, width, height, fps]))
        .digest("hex");

    const output = path.join(folder, `${name}.mp4`);

    if(fs.existsSync(output))
        return output;

    const input = segment.file
        ? ["-ss", String(segment.start), "-i", segment.file]
        : ["-f", "lavfi", "-i", `color=c=black:s=${width}x${height}:r=${fps}`];

    const filters = [
        `scale=${width}:${height}:force_original_aspect_ratio=increase`,
        `crop=${width}:${height}`,
        `fps=${fps}`,
        "setsar=1",
        // holds the last frame if a video turns out slightly short
        `tpad=stop_mode=clone:stop_duration=${segment.seconds}`
    ];

    if(segment.text){
        filters.push(
            `drawtext=text=${escapeDrawtext(segment.text)}:` +
            `expansion=none:fontfile='${FONT}':` +
            `fontsize=${segment.fontsize}:fontcolor=white:` +
            "x=(w-text_w)/2:y=(h-text_h)/2"
        );
    }

    const temp = `${output}.part.mp4`;

    await ffmpeg([
        ...input,
        "-an",
        "-vf", filters.join(","),
        "-frames:v", String(Math.round(segment.seconds * fps)),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-video_track_timescale", "15360",
        temp
    ]);

    fs.renameSync(temp, output);

    return output;

}


// Picks enough songs to cover the video, never the same one in both recaps
async function pickSongs(seconds, taken){

    const songs = fs.readdirSync(config.musicFolder)
        .filter(file => file.endsWith(".mp3") && !taken.includes(file))
        .map(file => ({ file, order: Math.random() }))
        .sort((a, b) => a.order - b.order);

    const picked = [];
    let covered = 0;

    for(const { file } of songs){

        if(covered >= seconds)
            break;

        covered += await getDuration(
            path.join(config.musicFolder, file)
        ) - SONG_OVERLAP;

        picked.push(file);

    }

    if(covered < seconds)
        throw new Error("Not enough music to cover the recap");

    return picked;

}


async function joinWithMusic(files, songs, seconds, output){

    const list = `${output}.txt`;

    fs.writeFileSync(
        list,
        files.map(file => `file '${file.replace(/'/g, "'\\''")}'`).join("\n")
    );

    const filters = songs.map((_, i) =>
        `[${i + 1}:a]aresample=44100,aformat=channel_layouts=stereo[s${i}]`
    );

    let last = "s0";

    for(let i = 1; i < songs.length; i++){
        filters.push(`[${last}][s${i}]acrossfade=d=${SONG_OVERLAP}[m${i}]`);
        last = `m${i}`;
    }

    filters.push(
        `[${last}]volume=${MUSIC_VOLUME},atrim=0:${seconds},` +
        `afade=t=out:st=${Math.max(0, seconds - 3)}:d=3[music]`
    );

    const temp = `${output}.part.mp4`;

    await ffmpeg([
        "-f", "concat", "-safe", "0", "-i", list,
        ...songs.flatMap(song =>
            ["-i", path.join(config.musicFolder, song)]
        ),
        "-filter_complex", filters.join(";"),
        "-map", "0:v", "-map", "[music]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        temp
    ]);

    fs.renameSync(temp, output);
    fs.unlinkSync(list);

}


async function build(outFolder){

    const planFile = path.join(outFolder, "plan.json");

    if(!fs.existsSync(planFile))
        throw new Error("No plan yet — scan your videos first");

    const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));

    const vlogs = plan.vlogs
        .filter(v => v.date)
        .sort((a, b) => a.date.localeCompare(b.date));

    if(vlogs.length === 0)
        throw new Error("No dated vlogs in the plan");

    const pieces = path.join(outFolder, "pieces");
    fs.mkdirSync(pieces, { recursive: true });

    const endingSeconds = await getDuration(ENDING);

    const recaps = {
        highlights: planHighlights(plan, vlogs, endingSeconds),
        days: planDays(plan, vlogs, endingSeconds)
    };

    for(const [name, segments] of Object.entries(recaps)){

        console.log(`🎬 ${name}: ${segments.length} pieces`);

        const files = await mapLimit(
            segments,
            segment => renderSegment(segment, pieces)
        );

        const seconds = segments.reduce(
            (sum, s) => sum + Math.round(s.seconds * fps) / fps,
            0
        );

        // Songs are saved in the plan so a rebuild keeps the same music.
        // Delete them from plan.json to get new ones.
        const lengths = await Promise.all(
            (plan.music[name] ?? []).map(song =>
                getDuration(path.join(config.musicFolder, song))
            )
        );

        const covered = lengths.reduce(
            (sum, length) => sum + length - SONG_OVERLAP,
            0
        );

        if(covered < seconds){

            const others = Object.entries(plan.music)
                .filter(([key]) => key !== name)
                .flatMap(([, songs]) => songs);

            plan.music[name] = await pickSongs(seconds, others);
            fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));

        }

        const output = path.join(
            outFolder,
            `${plan.year}-${name}.mp4`
        );

        await joinWithMusic(files, plan.music[name], seconds, output);

        console.log(`✅ ${output} (${Math.round(seconds)}s)`);

    }

}


module.exports = { build, style, getCountedStats };
