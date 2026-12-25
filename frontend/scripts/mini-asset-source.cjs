/* global __dirname */
const path = require('node:path');

// Keep new media outside the WeChat project without changing legacy public keys.
module.exports = function miniAssetSource(key) {
  const root = ['brand', 'share-rewards', 'avatars', 'three-card', 'sangong', 'holdem', 'sichuan', 'zombie', 'add-guide', 'gomoku', 'xiangqi', 'points', 'table-props'].includes(key.split('/')[0])
    ? '../assets' : '../../miniprogram/assets';
  return path.join(__dirname, root, key);
};
