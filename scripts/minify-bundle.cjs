const fs = require('node:fs');
let minify;
try {
  ({minify} = require('terser'));
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  console.error('Install the standalone build tools with npm ci.');
  process.exit(1);
}

async function main() {
  const html = fs.readFileSync(0, 'utf8');
  const scripts = /<script>\n([\s\S]*?)\n<\/script>/g;
  const chunks = [];
  let end = 0;
  for (const script of html.matchAll(scripts)) {
    const {code} = await minify(script[1], {
      // Default rewrites only, none of terser's unsafe ones. Top-level names stay, because scripts share them.
      compress: {toplevel: false},
      mangle: {toplevel: false},
      format: {comments: false, inline_script: true, quote_style: 1}
    });
    chunks.push(html.slice(end, script.index), '<script>\n', code, '\n</script>');
    end = script.index + script[0].length;
  }
  chunks.push(html.slice(end));
  process.stdout.write(chunks.join(''));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
