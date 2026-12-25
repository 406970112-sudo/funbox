/* global __dirname */
const path = require('node:path');

module.exports = function miniAssetSource(key) {
  return path.join(__dirname, '../assets', key);
};
