const fs=require('fs');
let t=fs.readFileSync('periodic-table.html','utf8');
t=t.replace("'hertz','percent','percentage','square','cubic','molar','molal','ppm','pb','cm3','cm','m3','cc','ml','micron','um','cal','calories',' calorie','btu','hp','watt','volts','volt','volts','tesla','gauss','ohms']);",
            "'hertz','percent','percentage','square','cubic','molar','molal','ppm','pb','cm3','cm','m3','cc','ml','micron','um','cal','calorie','btu','hp','tesla','gauss']);");
fs.writeFileSync('periodic-table.html',t);
console.log(t.includes("' calorie'") ? 'typo still present' : 'cleaned');
