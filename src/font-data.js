"use strict";

const fs = require("fs");
const path = require("path");

let cachedBase64 = null;

function getVazirmatnBase64(extensionPath) {
  if (cachedBase64) {
    return cachedBase64;
  }
  const fontPath = path.join(extensionPath, "fonts", "Vazirmatn.woff2");
  if (fs.existsSync(fontPath)) {
    const buffer = fs.readFileSync(fontPath);
    cachedBase64 = buffer.toString("base64");
    return cachedBase64;
  }
  return "";
}

module.exports = {
  getVazirmatnBase64,
};

