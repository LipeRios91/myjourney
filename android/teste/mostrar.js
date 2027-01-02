// Escreve um arquivo no registro do GitHub Actions, em texto, pra ser remontado
// fora dele: node mostrar.js <arquivo> <etiqueta>
const fs = require('fs'), path = require('path');
const [file, tag] = process.argv.slice(2), b = fs.readFileSync(file), t = b.toString('base64'), n = 8000;
console.log(`@@${tag} ${path.basename(file)} ${b.length} ${require('crypto').createHash('sha256').update(b).digest('hex')}`);
for (let i = 0; i < t.length; i += n) console.log('@@= ' + t.slice(i, i + n));
console.log('@@fim');
