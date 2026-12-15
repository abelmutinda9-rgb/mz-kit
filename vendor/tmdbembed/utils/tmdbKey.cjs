// Same public TMDB keys mz-kit already uses in vendor/water/tmdb.js.
const KEYS = ["439c478a771f35c05022f9feabcca01c", "1865f43a0549ca50d341dd9ab8b29f49", "e763e003f57245b0d5f47f2e16d946cf", "a0f3ec7ad97db59c00931e7a88a827da"];
function getTmdbApiKey() { return KEYS[Math.floor(Math.random() * KEYS.length)]; }
module.exports = { getTmdbApiKey };
