const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const distDir = path.join(__dirname, '..', 'dist', 'frontend');
const indexPath = path.join(distDir, 'index.html');

function sriHash(filePath) {
  const content = fs.readFileSync(filePath);
  const digest = crypto.createHash('sha384').update(content).digest('base64');
  return `sha384-${digest}`;
}

function addIntegrityAttributes(html) {
  return html.replace(/<(script|link)([^>]+?)(src|href)="([^"]+)"([^>]*)>/g, (match, tag, before, attrName, assetRef, after) => {
    if (/^https?:\/\//i.test(assetRef) || assetRef.startsWith('data:')) {
      return match;
    }
    if (tag === 'link' && !/rel="stylesheet"/i.test(`${before} ${after}`)) {
      return match;
    }
    if (/integrity=/i.test(match)) {
      return match;
    }
    const assetPath = path.join(distDir, assetRef.replace(/^\//, ''));
    if (!fs.existsSync(assetPath) || !fs.statSync(assetPath).isFile()) {
      return match;
    }
    const integrity = sriHash(assetPath);
    return `<${tag}${before}${attrName}="${assetRef}" integrity="${integrity}" crossorigin="anonymous"${after}>`;
  });
}

if (!fs.existsSync(indexPath)) {
  console.error('No se encontró dist/frontend/index.html. Ejecuta build primero.');
  process.exit(1);
}

const original = fs.readFileSync(indexPath, 'utf8');
const updated = addIntegrityAttributes(original);
fs.writeFileSync(indexPath, updated, 'utf8');
console.log('SRI aplicado en dist/frontend/index.html');
