const { execFile } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const ffprobePath = require("ffprobe-static").path;

// How many ffmpeg jobs run at once
const JOBS = 4;


function run(binary, args){

    return new Promise((resolve, reject) => {

        execFile(
            binary,
            args,
            { maxBuffer: 1024 * 1024 * 256 },
            (err, stdout, stderr) =>
                err
                    ? reject(new Error(stderr.slice(-1500) || err.message))
                    : resolve(stdout)
        );

    });

}


function ffmpeg(args){

    return run(
        ffmpegPath,
        ["-y", "-nostdin", "-v", "error", ...args]
    );

}


async function getDuration(file){

    const out = await run(ffprobePath, [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "csv=p=0",
        file
    ]);

    const duration = Number(out.trim());

    if(!(duration > 0))
        throw new Error("could not read its length");

    return duration;

}


// Like Promise.all(items.map(work)), but only JOBS at a time
async function mapLimit(items, work){

    const results = new Array(items.length);
    let next = 0;

    async function worker(){
        while(next < items.length){
            const i = next++;
            results[i] = await work(items[i], i);
        }
    }

    await Promise.all(
        Array.from({ length: JOBS }, worker)
    );

    return results;

}


module.exports = { ffmpeg, getDuration, mapLimit };
