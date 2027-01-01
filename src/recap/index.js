// Year-in-review videos. Makes files only — nothing is uploaded.
//
//   npm run recap -- scan <folder of vlogs>
//   npm run recap -- build
//
// Options: --year 2026   --out <folder>   --only days (or highlights)

const path = require("path");
const { parseArgs } = require("util");
const { scan } = require("./scan");
const { build } = require("./build");


async function main(){

    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            year: { type: "string", default: "2026" },
            out: { type: "string" },
            only: { type: "string" }
        }
    });

    const [command, folder] = positionals;

    const outFolder = path.resolve(
        values.out ??
        path.join(__dirname, "../../recap", values.year)
    );

    if(command === "scan" && folder)
        return scan(folder, outFolder, Number(values.year));

    if(command === "build")
        return build(outFolder, values.only);

    console.log(
        "Usage:\n" +
        "  npm run recap -- scan <folder of vlogs>\n" +
        "  npm run recap -- build"
    );

    process.exitCode = 1;

}


main().catch(err => {
    console.error("❌", err.message);
    process.exitCode = 1;
});
