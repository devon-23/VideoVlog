import { File } from "expo-file-system";
import { SERVER } from "../constants/config";


// Read a response safely: an empty / non-JSON body (e.g. dropped
// connection) becomes a readable error instead of "JSON Parse error".
async function readJson(response:Response){

    const text = await response.text();

    try {
        return JSON.parse(text);
    }
    catch {
        return {
            success:false,
            error:`Server returned ${response.status}${text ? `: ${text.slice(0,200)}` : " (empty response)"}`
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


async function uploadOne(jobId:number, video:any, index:number){

    const formData = new FormData();

    formData.append(
        "media",
        new File(video.uri),
        fileNameFor(video,index)
    );

    const response =
        await fetch(
            `${SERVER}/upload/${jobId}`,
            {
                method:"POST",
                body:formData
            }
        );

    const result = await readJson(response);

    if(!response.ok || !result.success){
        throw new Error(result.error ?? `Upload failed (${response.status})`);
    }

    return result;

}


export async function uploadVideos(
    videos:any[],
    onProgress?:(done:number,total:number)=>void
){

    const jobId = Date.now();

    // One clip per request, in order, with a couple of retries each —
    // a single dropped connection no longer loses the whole batch.
    for(let i = 0; i < videos.length; i++){

        let lastError:unknown;

        for(let attempt = 1; attempt <= 3; attempt++){

            try {
                await uploadOne(jobId, videos[i], i);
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
                error:`Clip ${i + 1} of ${videos.length} failed: ${String(lastError)}`
            };
        }

        onProgress?.(i + 1, videos.length);

    }


    // Kick off rendering; the server responds immediately.
    const response =
        await fetch(
            `${SERVER}/build/${jobId}`,
            { method:"POST" }
        );

    return readJson(response);

}
