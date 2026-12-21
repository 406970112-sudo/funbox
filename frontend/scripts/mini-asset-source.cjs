/* global __dirname */
const path = require('node:path');

// Keep game media outside the WeChat project without changing its public keys.
module.exports = function miniAssetSource(key) {
  const root = ['three-card', 'holdem', 'zombie'].includes(key.split('/')[0]) ? '../assets' : '../../miniprogram/assets';
  return path.join(__dirname, root, key);
};
