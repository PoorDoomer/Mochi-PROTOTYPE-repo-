// temp's two cleanup calls operate on exact file or directory names.
// Never interpret braces, brackets or wildcards in a generated path.
const { rm, rmSync } = require("node:fs");
const options = ({ maxBusyTries = 0 } = {}) => ({
  recursive: true,
  force: true,
  maxRetries: maxBusyTries,
});
module.exports = (file, opts, done) => rm(file, options(opts), done);
module.exports.sync = (file, opts) => rmSync(file, options(opts));
