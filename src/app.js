const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const generateVlog = require("./pipeline/generateVlog");

const {
    updateJob,
    getJob,
    subscribe
} = require("../jobs/jobState");


const app = express();

const PORT = 3000;


// -------------------------
// Middleware
// -------------------------

app.use(cors({
    origin: "http://localhost:5173"
}));

app.use(express.json());


// -------------------------
// File Upload Setup
// -------------------------

const upload = multer({
    dest: "temp/"
});


// -------------------------
// Live Status Stream
// -------------------------

app.get("/events", (req, res) => {

    res.setHeader(
        "Access-Control-Allow-Origin",
        "http://localhost:5173"
    );

    res.setHeader(
        "Content-Type",
        "text/event-stream"
    );

    res.setHeader(
        "Cache-Control",
        "no-cache"
    );

    res.setHeader(
        "Connection",
        "keep-alive"
    );


    res.write(
        `data: ${JSON.stringify(getJob())}\n\n`
    );


    subscribe(res);

});



// -------------------------
// Upload Endpoints
// -------------------------
//
// Flow (one file per request so a big batch can't kill one giant request):
//   1. POST /upload/:jobId    (field "media", one file)  — repeat per clip
//   2. POST /build/:jobId     — starts rendering, responds immediately
//   3. GET  /status or /events — watch progress

function getJobFolder(jobId){

    // Only allow numeric job ids so the path can't escape the jobs folder
    if(!/^\d+$/.test(String(jobId))){
        return null;
    }

    return path.join(
        __dirname,
        "jobs",
        String(jobId)
    );

}


app.post(
    "/upload/:jobId",
    upload.single("media"),
    (req,res)=>{

    try {

        const jobFolder =
            getJobFolder(req.params.jobId);

        if(!jobFolder || !req.file){

            if(req.file){
                fs.rmSync(req.file.path,{ force:true });
            }

            return res.status(400).json({
                success:false,
                error:"Invalid job id or missing file"
            });

        }


        fs.mkdirSync(
            jobFolder,
            {
                recursive:true
            }
        );


        fs.renameSync(
            req.file.path,
            path.join(
                jobFolder,
                path.basename(
                    req.body?.fileName || req.file.originalname
                )
            )
        );


        const count =
            fs.readdirSync(jobFolder).length;


        console.log(
            `📱 Received ${req.body?.fileName || req.file.originalname} (${count} so far)`
        );


        updateJob({

            status:"uploading",

            stage:`Received ${count} files`

        });


        res.json({
            success:true,
            count
        });

    }
    catch(err){

        console.error(err);

        res.status(500).json({
            success:false,
            error:err.message
        });

    }

});


let building = false;


app.post(
    "/build/:jobId",
    (req,res)=>{

    const jobId = req.params.jobId;

    const jobFolder =
        getJobFolder(jobId);


    if(!jobFolder || !fs.existsSync(jobFolder)){

        return res.status(400).json({
            success:false,
            error:"No uploaded files for this job"
        });

    }


    if(building){

        return res.status(409).json({
            success:false,
            error:"A vlog is already being built"
        });

    }


    building = true;


    updateJob({

        status:"processing",

        stage:"Creating vlog..."

    });


    // Respond right away — rendering can take many minutes, and holding
    // the phone's request open that long is what was timing out.
    res.json({
        success:true,
        jobId
    });


    generateVlog(jobFolder, jobId)
        .then(()=>{

            updateJob({

                status:"complete",

                stage:"Vlog complete 🎉"

            });

        })
        .catch(err=>{

            console.error(err);

            updateJob({

                status:"error",

                stage:
                err.message || "Something went wrong"

            });

        })
        .finally(()=>{

            building = false;

        });

});


app.get("/status", (req,res)=>{

    res.json(getJob());

});



// -------------------------
// Start Server
// -------------------------

const server = app.listen(
    PORT,
    ()=>{
        console.log(
            `🚀 VideoVlog server running on port ${PORT}`
        );
    }
);


// Node closes any request after 5 minutes by default. A single large
// 4K clip over Wi-Fi can take longer than that, so give uploads room.
server.requestTimeout = 30 * 60 * 1000;
server.headersTimeout = 60 * 1000;