// Controller suites supply their own API mocks and drive native lifecycle
// methods directly. The integrated gate is exercised in template-catalog.test.js.
const host = { withTemplate: (key, definition) => key.startsWith("game.")
  ? { canStartGame: () => true, finishGameSession() {}, ...definition }
  : definition };
const path = require.resolve("../../utils/template-host");
require.cache[path] = { id: path, filename: path, loaded: true, exports: host };
module.exports = host;
