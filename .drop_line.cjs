const fs=require('fs');
const lines=fs.readFileSync('periodic-table.html','utf8').split('\n');
const i=lines.findIndex(l=>l.trim().startsWith('const NUM ='));
if(i>=0){ lines.splice(i,1); fs.writeFileSync('periodic-table.html', lines.join('\n')); console.log('removed line', i+1); }
