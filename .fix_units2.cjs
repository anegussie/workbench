const fs = require('fs');
let t = fs.readFileSync('periodic-table.html', 'utf8');
t = t.replace("'hertz','percent','percentage','square','cubic','molar','molal']);",
              "'hertz','percent','percentage','square','cubic','molar','molal','ppm','pb','cm3','cm','m3','cc','ml','micron','um','cal','calories',' calorie','btu','hp','watt','volts','volt','volts','tesla','gauss','ohms']);");
t = t.replace(", abundance:'iso_abundance', isotopes:'iso_abundance',", ", abundance:'iso_abundance',");
fs.writeFileSync('periodic-table.html', t);
console.log('units extended:', t.includes("'ppm','pb','cm3'"), '| isotopes alias removed:', !t.includes("isotopes:'iso_abundance'"));
