const fs = require("fs");
const path = require("path");
const { ffmpeg, getDuration, mapLimit } = require("./ff");
const { escapeDrawtext } = require("../text/textRenderer");

const VIDEO_EXTENSIONS = [".mp4", ".mov", ".m4v", ".webm", ".mkv"];

const FONT = "/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf";

// Seconds each highlight clip lasts, and how many each month gets
const HIGHLIGHT_SECONDS = 2;
const HIGHLIGHTS_PER_MONTH = 8;

// Every vlog ends with about this much black screen
const ENDING_SECONDS = 2.2;


function findVideos(folder){

    return fs
        .readdirSync(folder, { recursive: true })
        .filter(file =>
            VIDEO_EXTENSIONS.includes(path.extname(file).toLowerCase()) &&
            !path.basename(file).startsWith(".")
        )
        .map(file => path.join(folder, file))
        .sort();

}


// Vlog titles end in the day of the year ("don't blink #42"). The "#" may be
// swapped for another symbol in downloaded file names, and duplicates get
// "(1)" added on the end.
function getDate(file, year){

    const name = path
        .basename(file, path.extname(file))
        .replace(/\s*\(\d+\)$/, "");

    const match = name.match(/(?:^|[^\d])(\d{1,3})$/);

    if(!match)
        return null;

    const date = new Date(Date.UTC(year, 0, Number(match[1])));

    return Number(match[1]) > 0 && date.getUTCFullYear() === year
        ? date.toISOString().slice(0, 10)
        : null;

}


// Measures every frame: movement, colour, brightness, blur and hard cuts
async function analyse(file){

    const out = await ffmpeg([
        "-i", file,
        "-an",
        "-vf",
        "scale=320:-2,format=yuv420p,scdet=threshold=10," +
        "signalstats,blurdetect,metadata=print:file=-",
        "-f", "null", "-"
    ]);

    const frames = [];

    for(const line of out.split("\n")){

        const time = line.match(/pts_time:([\d.]+)/);

        if(time){
            frames.push({ time: Number(time[1]), cut: false });
            continue;
        }

        const [key, value] = line.split("=");
        const frame = frames[frames.length - 1];

        if(key === "lavfi.scd.time") frame.cut = true;
        if(key === "lavfi.signalstats.YDIF") frame.motion = Number(value);
        if(key === "lavfi.signalstats.SATAVG") frame.colour = Number(value);
        if(key === "lavfi.signalstats.YAVG") frame.light = Number(value);
        if(key === "lavfi.blur") frame.blur = Number(value);

    }

    return frames;

}


function average(frames, key){

    const values = frames
        .map(frame => frame[key])
        .filter(Number.isFinite);

    return values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : 0;

}


const clamp = value => Math.max(0, Math.min(1, value));


// 0 to 1: sharp, colourful, well lit and moving, without being a shaky blur
function scoreWindow(frames){

    const motion = average(frames, "motion");
    const light = average(frames, "light");

    const score =
        0.35 * clamp((8 - average(frames, "blur")) / 5) +
        0.30 * clamp(average(frames, "colour") / 20) +
        0.35 * clamp(motion / 14);

    return score *
        clamp(light / 50) *
        (motion > 20 ? 0.6 : 1);

}


function hasCut(frames){

    // a cut on the very first frame is just the start of the shot
    return frames.slice(1).some(frame => frame.cut);

}


function framesBetween(frames, start, seconds){

    return frames.filter(frame =>
        frame.time >= start - 0.001 &&
        frame.time < start + seconds - 0.001
    );

}


function findHighlight(frames, duration){

    const lastStart = Math.max(
        0,
        duration - ENDING_SECONDS - HIGHLIGHT_SECONDS
    );

    const windows = [];

    for(let start = 0; start <= lastStart; start += 0.25){

        const inside =
            framesBetween(frames, start, HIGHLIGHT_SECONDS);

        windows.push({
            start,
            // only use a window with a cut in it if there's nothing else
            score: scoreWindow(inside) * (hasCut(inside) ? 0.4 : 1)
        });

    }

    return windows.reduce((best, window) =>
        window.score > best.score ? window : best
    );

}


// The date is on screen from 1s to 3s, before any quote text
function findDaySecond(frames, duration){

    const starts = [1.5, 1.25, 1.75, 1, 2]
        .filter(start => start + 1 <= duration - ENDING_SECONDS);

    // Very short vlog: take the last second before the black ending
    if(starts.length === 0)
        return Number(Math.max(0, duration - ENDING_SECONDS - 1).toFixed(2));

    return starts.find(start =>
        !hasCut(framesBetween(frames, start, 1))
    ) ?? starts[0];

}


async function scanVideo(file, year){

    const duration = await getDuration(file);
    const frames = await analyse(file);
    const best = findHighlight(frames, duration);

    return {
        file,
        date: getDate(file, year),
        duration: Number(duration.toFixed(2)),
        dayStart: findDaySecond(frames, duration),
        highlightStart: best.start,
        score: Number(best.score.toFixed(3)),
        highlight: false
    };

}


// Tops each month up to HIGHLIGHTS_PER_MONTH, leaving existing picks alone.
// Only new vlogs are considered, so clips you turned off stay off.
function pickHighlights(vlogs, isNew){

    const months = new Set(
        vlogs.filter(v => v.date).map(v => v.date.slice(0, 7))
    );

    for(const month of months){

        const inMonth = vlogs.filter(v => v.date?.startsWith(month));

        let room =
            HIGHLIGHTS_PER_MONTH -
            inMonth.filter(v => v.highlight).length;

        inMonth
            .filter(v => isNew(v) && v.duration >= HIGHLIGHT_SECONDS)
            .sort((a, b) => b.score - a.score)
            .forEach(v => {
                if(room-- > 0) v.highlight = true;
            });

    }

}


// One sheet per month, three frames from every vlog, for spotting concerts,
// trips and so on, and for swapping highlights
async function makeSheets(vlogs, folder){

    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder, { recursive: true });

    const rows = await mapLimit(vlogs, async (vlog, i) => {

        const row = path.join(folder, `row-${i}.jpg`);
        const usable = Math.max(0.1, vlog.duration - ENDING_SECONDS);

        const label =
            `${vlog.date ?? "no date"}${vlog.highlight ? " *" : ""}`;

        await ffmpeg([
            ...[0.15, 0.5, 0.85].flatMap(part => [
                "-ss", (usable * part).toFixed(2), "-i", vlog.file
            ]),
            "-filter_complex",
            [0, 1, 2].map(n =>
                `[${n}:v]scale=320:180:force_original_aspect_ratio=decrease,` +
                `pad=320:180:(ow-iw)/2:(oh-ih)/2,setsar=1[f${n}]`
            ).join(";") +
            ";[f0][f1][f2]hstack=inputs=3," +
            `drawtext=text=${escapeDrawtext(label)}:expansion=none:` +
            `fontfile='${FONT}':fontsize=24:fontcolor=white:` +
            "box=1:boxcolor=black@0.6:x=6:y=6",
            "-frames:v", "1",
            row
        ]);

        return { month: vlog.date?.slice(0, 7) ?? "no-date", row };

    });

    const months = [...new Set(rows.map(r => r.month))];

    await mapLimit(months, async month => {

        const files = rows
            .filter(r => r.month === month)
            .map(r => r.row);

        await ffmpeg([
            ...files.flatMap(file => ["-i", file]),
            "-filter_complex",
            files.map((_, n) => `[${n}:v]`).join("") +
            `concat=n=${files.length}:v=1:a=0,` +
            `tile=2x${Math.ceil(files.length / 2)}:padding=6`,
            "-frames:v", "1",
            path.join(folder, `${month}.jpg`)
        ]);

    });

    rows.forEach(r => fs.unlinkSync(r.row));

}


async function scan(videoFolder, outFolder, year){

    const planFile = path.join(outFolder, "plan.json");

    // Re-scanning keeps every edit already made to the plan
    const plan = fs.existsSync(planFile)
        ? JSON.parse(fs.readFileSync(planFile, "utf8"))
        : { year, vlogs: [], stats: [], music: {} };

    const known = new Set(
        plan.vlogs.map(v => path.basename(v.file))
    );

    const videos = findVideos(path.resolve(videoFolder));

    // The folder may have moved since the last scan
    plan.vlogs.forEach(vlog => {
        vlog.file = videos.find(file =>
            path.basename(file) === path.basename(vlog.file)
        ) ?? vlog.file;
    });

    const fresh = videos.filter(file =>
        !known.has(path.basename(file))
    );

    console.log(`${videos.length} videos found, ${fresh.length} new`);

    let done = 0;

    const scanned = await mapLimit(fresh, async file => {

        try {
            return await scanVideo(file, year);
        } catch(err) {
            console.log(`⚠️  Skipped ${path.basename(file)}: ${err.message}`);
            return null;
        } finally {
            if(++done % 25 === 0 || done === fresh.length)
                console.log(`scanned ${done}/${fresh.length}`);
        }

    });

    const added = scanned.filter(Boolean);

    plan.vlogs.push(...added);

    plan.vlogs.sort((a, b) =>
        (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
        a.file.localeCompare(b.file)
    );

    const isNew = new Set(added);
    pickHighlights(plan.vlogs, vlog => isNew.has(vlog));

    fs.mkdirSync(outFolder, { recursive: true });
    fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));

    await makeSheets(plan.vlogs, path.join(outFolder, "sheets"));

    const undated = plan.vlogs.filter(v => !v.date);

    if(undated.length > 0){
        console.log(
            "⚠️  No day number in these titles — they're left out until " +
            "you set their \"date\" in plan.json:"
        );
        undated.forEach(v => console.log("   ", path.basename(v.file)));
    }

    const byDate = {};

    plan.vlogs
        .filter(v => v.date)
        .forEach(v => (byDate[v.date] ??= []).push(path.basename(v.file)));

    Object.entries(byDate)
        .filter(([, files]) => files.length > 1)
        .forEach(([date, files]) =>
            console.log(`⚠️  Same day (${date}): ${files.join(", ")}`)
        );

    console.log("Plan:", planFile);

}


module.exports = { scan, getDate, HIGHLIGHT_SECONDS };
