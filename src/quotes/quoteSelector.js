const quotes = require("./quotes.json");

const {
    wasUsed,
    markUsed
} = require("../../history/historyManager.js");

const {
    fitsVideo,
    getMisfit
} = require("./quoteTiming");

// availableSeconds = how long the video has for the quote, not counting
// the date at the start or the black ending screen
function getRandomQuote(availableSeconds){
    let available =
        quotes.filter(q => {


            const quoteText =
                q.sections.join(" ");


            return !wasUsed(
                "quotes",
                quoteText
            );


        });

    if(available.length === 0){
        throw new Error(
            "No unused quotes remaining"
        );
    }

    let candidates =
        available.filter(q =>
            fitsVideo(q, availableSeconds)
        );

    // Nothing the right length left — use whatever comes closest
    if(candidates.length === 0){

        const smallestMisfit =
            Math.min(
                ...available.map(q =>
                    getMisfit(q, availableSeconds)
                )
            );

        candidates =
            available.filter(q =>
                getMisfit(q, availableSeconds) === smallestMisfit
            );

    }

    const quote =
        candidates[
            Math.floor(
                Math.random()
                *
                candidates.length
            )
        ];

    markUsed(
        "quotes",
        quote.sections.join(" ")
    );

    return quote;

}

module.exports = getRandomQuote;