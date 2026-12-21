import { File, UploadType } from "expo-file-system";
import { SERVER } from "../constants/config";


// If no bytes move for this long, the connection is considered dead
// and the clip is retried (instead of spinning forever).
const STALL_TIMEOUT_MS = 45 * 1000;

// How long to wait for the server to answer the reachability check.
const PING_TIMEOUT_MS = 5 * 1000;


export type UploadProgress = {
    index:number;        // which clip (0-based)
    total:number;        // number of clips
    bytesSent:number;    // bytes sent for the current clip
    totalBytes:number;   // size of the current clip
};


function parseJson(text:string, status:number){

    try {
        return JSON.parse(text);
    }
    catch {
        return {
            success:false,
            error:`Server returned ${status}${text ? `: ${text.slice(0,200)}` : " (empty response)"}`
        };
    }

}


function fileNameFor(video:any, index:number){

    if(video.fileName){
        return video.fileName;
    }

    // Keep the extension so the server recognises the file type
    const ext =
        video.uri.split("?")[0].split(".").pop() ?? "mov";

    return `media_${index}.${ext}`;

}


// Fail fast with a clear message if the phone can't reach the server
// (wrong IP, laptop asleep, different Wi-Fi network, firewall...).
async function checkServer(){

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);

    try {
        const response = await fetch(`${SERVER}/status`, { signal:controller.signal });
        if(!response.ok){
            throw new Error(`status ${response.status}`);
        }
    }
    catch {
        throw new Error(
            `Can't reach the server at ${SERVER}. Is it running, and is the phone on the same Wi-Fi?`
        );
    }
    finally {
        clearTimeout(timer);
    }

}


async function uploadOne(
    jobId:number,
    video:any,
    index:number,
    onBytes:(bytesSent:number,totalBytes:number)=>void
){

    const controller = new AbortController();
    let stalled = false;
    let watchdog:ReturnType<typeof setTimeout> | undefined;

    const resetWatchdog = () => {
        if(watchdog) clearTimeout(watchdog);
        watchdog = setTimeout(() => {
            stalled = true;
            controller.abort();
        }, STALL_TIMEOUT_MS);
    };

    resetWatchdog();

    try {

        // Native upload: streams the file straight from disk instead of
        // building the multipart body in JS memory.
        const result =
            await new File(video.uri).upload(
                `${SERVER}/upload/${jobId}`,
                {
                    uploadType:UploadType.MULTIPART,
                    fieldName:"media",
                    mimeType:video.mimeType ?? undefined,
                    parameters:{ fileName:fileNameFor(video,index) },
                    sessionType:"foreground",
                    signal:controller.signal,
                    onProgress:({ bytesSent, totalBytes }) => {
                        resetWatchdog();
                        onBytes(bytesSent,totalBytes);
                    }
                }
            );

        const body = parseJson(result.body, result.status);

        if(result.status < 200 || result.status >= 300 || !body.success){
            throw new Error(body.error ?? `Upload failed (${result.status})`);
        }

        return body;

    }
    catch(error){

        if(stalled){
            throw new Error(`Upload stalled (no progress for ${STALL_TIMEOUT_MS / 1000}s)`);
        }

        throw error;

    }
    finally {

        if(watchdog) clearTimeout(watchdog);

    }

}


export async function uploadVideos(
    videos:any[],
    onProgress?:(progress:UploadProgress)=>void
){

    try {
        await checkServer();
    }
    catch(error){
        return { success:false, error:(error as Error).message };
    }

    const jobId = Date.now();

    // One clip per request, in order, with a couple of retries each —
    // a single dropped connection no longer loses the whole batch.
    for(let i = 0; i < videos.length; i++){

        let lastError:unknown;

        for(let attempt = 1; attempt <= 3; attempt++){

            try {
                await uploadOne(jobId, videos[i], i, (bytesSent,totalBytes) =>
                    onProgress?.({ index:i, total:videos.length, bytesSent, totalBytes })
                );
                lastError = undefined;
                break;
            }
            catch(error){
                lastError = error;
                console.log(`Upload ${i + 1} attempt ${attempt} failed`, error);
            }

        }

        if(lastError){
            return {
                success:false,
                error:`Clip ${i + 1} of ${videos.length} failed: ${(lastError as Error)?.message ?? String(lastError)}`
            };
        }

    }


    // Kick off rendering; the server responds immediately.
    const response =
        await fetch(
            `${SERVER}/build/${jobId}`,
            { method:"POST" }
        );

    return parseJson(await response.text(), response.status);

}
