// Works out how long a quote needs on screen, so the quote can be matched
// to the length of the video. Tweak the numbers here to change the feel.

// The date is on screen first; the quote starts after it
const QUOTE_START = 3;

// Quick read of one section: a beat to notice it, plus time per word
const SECONDS_PER_SECTION = 0.5;
const SECONDS_PER_WORD = 0.3;

// A quote fits when its sections would stay up for between 1.25x (snappy)
// and 3x (slow) that quick read time
const MIN_PACE = 1.25;
const MAX_PACE = 3;


function getReadingTime(section){

    const words =
        section.trim().split(/\s+/).length;

    return SECONDS_PER_SECTION + words * SECONDS_PER_WORD;

}


// The last section is left out: it always sits on the black ending screen,
// so it doesn't use up any of the video's own time
function getQuoteReadingTime(quote){

    return quote.sections
        .slice(0, -1)
        .reduce(
            (total, section) => total + getReadingTime(section),
            0
        );

}


// 1 = quick read, higher = each section stays on screen longer
function getPace(quote, availableSeconds){

    // floors keep single-section quotes and tiny videos from dividing by 0
    return Math.max(availableSeconds, 0.1) /
        Math.max(getQuoteReadingTime(quote), 0.1);

}


function fitsVideo(quote, availableSeconds){

    const pace = getPace(quote, availableSeconds);

    return pace >= MIN_PACE && pace <= MAX_PACE;

}


// 0 when the pace is in range, growing the further outside it is
function getMisfit(quote, availableSeconds){

    const pace = getPace(quote, availableSeconds);

    return Math.max(
        0,
        Math.log(MIN_PACE / pace),
        Math.log(pace / MAX_PACE)
    );

}


module.exports = {
    QUOTE_START,
    getReadingTime,
    getQuoteReadingTime,
    fitsVideo,
    getMisfit
};
