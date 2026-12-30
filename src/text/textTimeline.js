const { getRandomPosition } = require("./textPosition");
const { QUOTE_START, getReadingTime } = require("../quotes/quoteTiming");

function buildTextTimeline(date, quoteSections, duration, endingStart) {

    const timeline = [];


    timeline.push({

    text: date,   // <-- was date.toLocaleDateString()

    type: "date",

    start: 1,

    end: 3,

    position: "top"

});


    const available =
        endingStart - QUOTE_START;


    // Longer sections get a bigger share of the time than short ones
    const readingTimes =
        quoteSections.map(getReadingTime);

    const totalReadingTime =
        readingTimes.reduce((sum, time) => sum + time, 0);


    let start = QUOTE_START;


    quoteSections.forEach((section,index)=>{

        const end =
            index === quoteSections.length - 1

                ? endingStart

                : start +
                    available *
                    readingTimes[index] / totalReadingTime;

        timeline.push({

            text: section,

            type:"quote",

            start: Number(start.toFixed(2)),

            end: Number(end.toFixed(2)),

            position: getRandomPosition()

        });

        start = end;

    });


    return timeline;

}


module.exports = buildTextTimeline;